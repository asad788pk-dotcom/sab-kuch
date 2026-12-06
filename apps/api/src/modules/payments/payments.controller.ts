import { BadRequestException, Body, Controller, ForbiddenException, Logger, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Public, Roles } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { OrdersService } from '../orders/orders.service';

/**
 * Gateway adapters. Each gateway gets: initiate() -> payload/redirect for the app, and a server-to-server
 * callback that is signature-verified before the order is marked paid.
 *
 * IMPORTANT: field names / hashing below follow the general JazzCash pattern (HMAC-SHA256 over
 * '&'-joined values sorted by key, prefixed with the integrity salt). Confirm against the current
 * merchant integration guide you receive from JazzCash / Easypaisa / your Raast PSP before go-live.
 */
export interface PaymentGateway {
  initiate(p: { txnRef: string; orderNumber: string; amount: number; customerPhone: string }): Promise<Record<string, unknown>>;
  verifyCallback(body: Record<string, string>): { ok: boolean; success: boolean; txnRef: string };
}

export class JazzCashGateway implements PaymentGateway {
  constructor(private salt = process.env.JAZZCASH_INTEGRITY_SALT ?? '', private merchantId = process.env.JAZZCASH_MERCHANT_ID ?? '') {}

  private sign(fields: Record<string, string>) {
    const values = Object.keys(fields).filter((k) => k.startsWith('pp_') && k !== 'pp_SecureHash' && fields[k] !== '')
      .sort().map((k) => fields[k]);
    return createHmac('sha256', this.salt).update([this.salt, ...values].join('&')).digest('hex').toUpperCase();
  }

  async initiate(p: { txnRef: string; orderNumber: string; amount: number; customerPhone: string }) {
    const fields: Record<string, string> = {
      pp_MerchantID: this.merchantId,
      pp_TxnRefNo: p.txnRef,
      pp_Amount: String(Math.round(p.amount * 100)), // paisa
      pp_TxnCurrency: 'PKR',
      pp_BillReference: p.orderNumber,
      pp_Description: `Order ${p.orderNumber}`,
      pp_MobileNumber: p.customerPhone.replace('+92', '0'),
    };
    return { ...fields, pp_SecureHash: this.sign(fields) };
  }

  verifyCallback(body: Record<string, string>) {
    const expected = Buffer.from(this.sign(body));
    const got = Buffer.from(String(body.pp_SecureHash ?? '').toUpperCase());
    const ok = expected.length === got.length && timingSafeEqual(expected, got);
    return { ok, success: body.pp_ResponseCode === '000', txnRef: body.pp_TxnRefNo };
  }
}

@Controller('payments')
export class PaymentsController {
  private log = new Logger(PaymentsController.name);
  private gateways: Record<string, PaymentGateway> = { JAZZCASH: new JazzCashGateway() /*, EASYPAISA, RAAST, CARD */ };

  constructor(private db: DatabaseService, private orders: OrdersService) {}

  @Roles('customer') @Post('orders/:orderId/initiate')
  async initiate(@Param('orderId', ParseUUIDPipe) orderId: string, @CurrentUser() u: AuthUser) {
    const o = await this.db.one(
      `SELECT o.*, us.phone FROM orders o JOIN users us ON us.id = o.customer_id WHERE o.id = $1`, [orderId]);
    if (o?.customer_id !== u.sub) throw new ForbiddenException();
    if (o.status !== 'pending_payment') throw new BadRequestException('Is order ki payment pehle hi ho chuki ya zaroorat nahi.');
    const gw = this.gateways[o.payment_method];
    if (!gw) throw new BadRequestException(`${o.payment_method} not enabled yet`);
    const txnRef = 'T' + Date.now().toString(36).toUpperCase() + randomBytes(4).toString('hex').toUpperCase();
    const p = await this.db.one(
      `INSERT INTO payments (order_id, method, amount, gateway_txn_ref) VALUES ($1,$2,$3,$4) RETURNING id`,
      [orderId, o.payment_method, o.total_amount, txnRef]);
    return { paymentId: p.id, gateway: o.payment_method, payload: await gw.initiate({
      txnRef, orderNumber: o.order_number, amount: Number(o.total_amount), customerPhone: o.phone }) };
  }

  /** Server-to-server callback (IPN). Idempotent. */
  @Public() @Post('callback/:gateway')
  async callback(@Param('gateway') gateway: string, @Body() body: Record<string, string>) {
    const gw = this.gateways[gateway.toUpperCase()];
    if (!gw) throw new BadRequestException();
    const v = gw.verifyCallback(body);
    if (!v.ok) { this.log.warn(`Bad signature from ${gateway}`); throw new ForbiddenException(); }

    const order = await this.db.tx(async (c) => {
      const pay = await this.db.one(
        `UPDATE payments SET status = $2, gateway_response = $3, updated_at = NOW()
         WHERE gateway_txn_ref = $1 AND status = 'pending' RETURNING order_id`,
        [v.txnRef, v.success ? 'paid' : 'failed', body], c);
      if (!pay || !v.success) return null;
      await this.db.query(`UPDATE orders SET payment_status = 'paid' WHERE id = $1`, [pay.order_id], c);
      await this.orders.transition(pay.order_id, 'placed', null, 'payment received', c);
      return this.db.one(
        `SELECT id, order_number, status, total_amount, store_id AS "storeId", order_flow AS flow FROM orders WHERE id = $1`,
        [pay.order_id], c);
    });
    if (order) this.orders.afterPlaced(order);
    return { ok: true };
  }
}
