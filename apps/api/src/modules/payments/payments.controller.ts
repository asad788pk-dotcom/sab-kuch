import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { securityEvent } from '../../common/security/security-log';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Public, Roles } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { OrdersService } from '../orders/orders.service';
import { t as tt } from '../../common/i18n';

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
  /** False until the merchant keys are set: a gateway with an empty secret would accept forged callbacks. */
  readonly enabled: boolean;
  verifyCallback(body: Record<string, string>): { ok: boolean; success: boolean; txnRef: string; amountPaisa: number };
}

export class JazzCashGateway implements PaymentGateway {
  readonly enabled: boolean;
  constructor(private salt = process.env.JAZZCASH_INTEGRITY_SALT ?? '', private merchantId = process.env.JAZZCASH_MERCHANT_ID ?? '') {
    this.enabled = salt.length >= 8 && merchantId.length > 0;
  }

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
    if (!this.enabled || typeof body !== 'object' || !body) return { ok: false, success: false, txnRef: '', amountPaisa: NaN };
    const expected = Buffer.from(this.sign(body));
    const got = Buffer.from(String(body.pp_SecureHash ?? '').toUpperCase());
    const ok = expected.length === got.length && timingSafeEqual(expected, got);
    return { ok, success: body.pp_ResponseCode === '000', txnRef: String(body.pp_TxnRefNo ?? ''), amountPaisa: Number(body.pp_Amount) };
  }
}

/**
 * Ways to pay that work right now. Cash on delivery always; an online gateway only once its merchant
 * keys are set (owner decision 2026-12-10: COD only until JazzCash/Easypaisa are signed up).
 */
export function enabledPaymentMethods(): string[] {
  return ['COD', ...(new JazzCashGateway().enabled ? ['JAZZCASH'] : [])];
}
export const ONLY_COD_MESSAGE = tt('For now only Cash on Delivery works. JazzCash / Easypaisa are coming soon.', 'ابھی صرف گھر پر کیش (Cash on Delivery) چلتا ہے۔ JazzCash / Easypaisa جلد آ رہے ہیں۔');

@Controller('payments')
export class PaymentsController {
  /** Only gateways whose merchant keys are set. */
  private gateways: Record<string, PaymentGateway> = Object.fromEntries(
    Object.entries({ JAZZCASH: new JazzCashGateway() /*, EASYPAISA, RAAST, CARD */ } as Record<string, PaymentGateway>)
      .filter(([, g]) => g.enabled));

  constructor(private db: DatabaseService, private orders: OrdersService) {}

  /** The apps ask which ways to pay to show. */
  @Public() @Get('methods')
  methods() {
    return { methods: enabledPaymentMethods() };
  }

  @Roles('customer') @Post('orders/:orderId/initiate')
  async initiate(@Param('orderId', ParseUUIDPipe) orderId: string, @CurrentUser() u: AuthUser) {
    const o = await this.db.one(
      `SELECT o.*, us.phone FROM orders o JOIN users us ON us.id = o.customer_id WHERE o.id = $1`, [orderId]);
    if (o?.customer_id !== u.sub) throw new ForbiddenException();
    if (o.status !== 'pending_payment') throw new BadRequestException(tt('This order is already paid or needs no payment.', 'اس آرڈر کی ادائیگی پہلے ہی ہو چکی یا ضرورت نہیں۔'));
    const gw = this.gateways[o.payment_method];
    if (!gw) throw new BadRequestException(`${o.payment_method} not enabled yet`);
    const txnRef = 'T' + Date.now().toString(36).toUpperCase() + randomBytes(4).toString('hex').toUpperCase();
    const p = await this.db.one(
      `INSERT INTO payments (order_id, method, amount, gateway_txn_ref) VALUES ($1,$2,$3,$4) RETURNING id`,
      [orderId, o.payment_method, o.total_amount, txnRef]);
    return { paymentId: p.id, gateway: o.payment_method, payload: await gw.initiate({
      txnRef, orderNumber: o.order_number, amount: Number(o.total_amount), customerPhone: o.phone }) };
  }

  /**
   * One cart, several shops: one online payment for the whole order (the group total). When it arrives every
   * shop's part is marked paid and goes to its shop; each shop's account still gets only its own bill.
   */
  @Roles('customer') @Post('groups/:groupId/initiate')
  async initiateGroup(@Param('groupId', ParseUUIDPipe) groupId: string, @CurrentUser() u: AuthUser) {
    const g = await this.db.one(
      `SELECT g.*, us.phone,
              (SELECT COALESCE(sum(total_amount),0) FROM orders WHERE group_id = g.id AND status = 'pending_payment') AS due
       FROM order_groups g JOIN users us ON us.id = g.customer_id WHERE g.id = $1`, [groupId]);
    if (g?.customer_id !== u.sub) throw new ForbiddenException();
    if (Number(g.due) <= 0) throw new BadRequestException(tt('This order is already paid or needs no payment.', 'اس آرڈر کی ادائیگی پہلے ہی ہو چکی یا ضرورت نہیں۔'));
    const gw = this.gateways[g.payment_method];
    if (!gw) throw new BadRequestException(`${g.payment_method} not enabled yet`);
    const txnRef = 'G' + Date.now().toString(36).toUpperCase() + randomBytes(4).toString('hex').toUpperCase();
    const p = await this.db.one(
      `INSERT INTO payments (group_id, method, amount, gateway_txn_ref) VALUES ($1,$2,$3,$4) RETURNING id`,
      [groupId, g.payment_method, g.due, txnRef]);
    return { paymentId: p.id, gateway: g.payment_method, payload: await gw.initiate({
      txnRef, orderNumber: g.group_number, amount: Number(g.due), customerPhone: g.phone }) };
  }

  /** Server-to-server callback (IPN). Idempotent. */
  @Public() @Post('callback/:gateway')
  async callback(@Param('gateway') gateway: string, @Body() body: Record<string, string>, @Req() req: Request) {
    const gw = this.gateways[gateway.toUpperCase()];
    if (!gw) { securityEvent('payment.callback_unknown_gateway', req.ip, gateway.slice(0, 20)); throw new BadRequestException(); }
    const v = gw.verifyCallback(body);
    if (!v.ok) { securityEvent('payment.bad_signature', req.ip, gateway.slice(0, 20)); throw new ForbiddenException(); }

    const order = await this.db.tx(async (c) => {
      const p = await this.db.one(`SELECT id, amount FROM payments WHERE gateway_txn_ref = $1 AND status = 'pending' FOR UPDATE`, [v.txnRef], c);
      if (!p) return null;
      // A correctly signed message for a different amount is still not this payment.
      const amountOk = Math.round(Number(p.amount) * 100) === v.amountPaisa;
      if (!amountOk) securityEvent('payment.amount_mismatch', req.ip, `txn ${v.txnRef}`);
      const paid = v.success && amountOk;
      const pay = await this.db.one(
        `UPDATE payments SET status = $2, gateway_response = $3, updated_at = NOW() WHERE id = $1 RETURNING order_id, group_id`,
        [p.id, paid ? 'paid' : 'failed', body], c);
      if (!pay || !paid) return null;
      // A whole multi-shop order paid at once: every shop's part still waiting for payment.
      const ids: string[] = pay.group_id
        ? (await this.db.query(`SELECT id FROM orders WHERE group_id = $1 AND status = 'pending_payment' ORDER BY created_at`,
            [pay.group_id], c)).rows.map((r) => r.id)
        : [pay.order_id];
      if (pay.group_id) await this.db.query(`UPDATE order_groups SET payment_status = 'paid', updated_at = NOW() WHERE id = $1`, [pay.group_id], c);
      const out = [];
      for (const id of ids) {
        await this.db.query(`UPDATE orders SET payment_status = 'paid' WHERE id = $1`, [id], c);
        await this.orders.transition(id, 'placed', null, 'payment received', c);
        await this.orders.startPackingIfAgreed(c, id);   // a paid medicine bill goes straight to packing
        out.push(await this.db.one(
          `SELECT id, order_number, status, total_amount, store_id AS "storeId", order_flow AS flow FROM orders WHERE id = $1`, [id], c));
      }
      return out;
    });
    for (const o of order ?? []) this.orders.afterPlaced(o);
    return { ok: true };
  }
}
