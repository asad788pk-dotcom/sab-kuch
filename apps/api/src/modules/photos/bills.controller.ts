import { Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { createHmac, timingSafeEqual } from 'crypto';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Public } from '../../common/auth/decorators';
import { can } from '../../common/auth/permissions';
import { env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import { BILL_SCRIPT } from './bill-script';
import { currentLang, t as tt } from '../../common/i18n';

type Kind = 'order' | 'group' | 'booking';
type View = 'customer' | 'store' | 'office';
const KINDS: Kind[] = ['order', 'group', 'booking'];


/**
 * Printable bill ("pakki parchi") for an order, a multi-shop order or a service job.
 *   GET /bills/:kind/:id/link  (logged in: the customer, the business, or office staff) -> { url }
 *   GET /bill/:kind/:id?v=&exp=&sig=   (no login: the signed link, 30 minutes) -> a plain HTML page with a
 *       Print button. On a phone or computer the browser's print screen also has "Save as PDF".
 * The customer's bill names the business only by its code ("Pharmacy #8FCB"), the business's bill names the
 * customer by first name only; no phone numbers on either.
 */
@Controller()
export class BillsController {
  constructor(private db: DatabaseService) {}

  @Get('bills/:kind/:id/link')
  async link(@Param('kind') kind: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    const k = kindOf(kind);
    const view = await this.viewFor(k, id, u);
    const exp = Math.floor(Date.now() / 1000) + 1800;
    const path = `/v1/bill/${k}/${id}?v=${view}&exp=${exp}&sig=${sign(k, id, view, exp)}${currentLang() === 'ur' ? '&lang=ur' : ''}`;
    return { url: env.PUBLIC_API_URL ? env.PUBLIC_API_URL.replace(/\/+$/, '') + path : path };
  }

  @Public() @Get('bill/:kind/:id')
  async page(@Param('kind') kind: string, @Param('id', ParseUUIDPipe) id: string,
             @Query('v') v: string, @Query('exp') exp: string, @Query('sig') sig: string, @Res() res: Response) {
    const k = kindOf(kind);
    const view = (['customer', 'store', 'office'] as View[]).includes(v as View) ? (v as View) : null;
    if (!view || !verify(k, id, view, Number(exp), sig ?? '')) throw new ForbiddenException(tt('The bill link has expired. Open it again from the app.', 'بل کا لنک پرانا ہو گیا۔ ایپ سے دوبارہ کھولیں۔'));
    const body = k === 'order' ? await this.orderBill(id, view) : k === 'group' ? await this.groupBill(id) : await this.bookingBill(id, view);
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.setHeader('cache-control', 'private, no-store');
    res.send(page(body));
  }

  /** Who is asking decides which names the bill shows. */
  private async viewFor(k: Kind, id: string, u: AuthUser): Promise<View> {
    if (k === 'group') {
      const g = await this.db.one(`SELECT customer_id FROM order_groups WHERE id = $1`, [id]);
      if (!g) throw new NotFoundException();
      if (g.customer_id === u.sub) return 'customer';
      if (can(u, 'orders.view')) return 'office';
      throw new ForbiddenException();
    }
    const row = await this.db.one(
      k === 'order' ? `SELECT customer_id, store_id FROM orders WHERE id = $1` : `SELECT customer_id, store_id FROM service_bookings WHERE id = $1`, [id]);
    if (!row) throw new NotFoundException();
    if (row.customer_id === u.sub) return 'customer';
    if (row.store_id && u.storeIds?.includes(row.store_id)) return 'store';
    if (can(u, 'orders.view')) return 'office';
    throw new ForbiddenException();
  }

  private async orderBill(id: string, view: View) {
    const o = await this.db.one(
      `SELECT o.order_number, o.status, o.payment_method, o.payment_status, o.subtotal, o.discount_amount, o.delivery_fee, o.total_amount,
              o.delivery_address, o.delivery_mode, o.placed_at, o.delivered_at, o.customer_note,
              s.store_name, partner_alias(COALESCE(o.original_store_id, o.store_id)) AS alias,
              split_part(COALESCE(cu.full_name, 'Customer'), ' ', 1) AS customer_first,
              (SELECT g.group_number FROM order_groups g WHERE g.id = o.group_id) AS group_number
       FROM orders o JOIN stores s ON s.id = o.store_id JOIN users cu ON cu.id = o.customer_id WHERE o.id = $1`, [id]);
    if (!o) throw new NotFoundException();
    const items = (await this.db.query(
      `SELECT product_name, variant_label, quantity, unit_price, line_total FROM order_items WHERE order_id = $1 ORDER BY id`, [id])).rows;
    const from = view === 'customer' ? o.alias : o.store_name;
    return `
      ${head(tt('Bill', 'بل'), o.order_number, o.placed_at)}
      <div class="row"><div><b>${tt('Shop', 'دکان')}:</b> ${h(from)}</div><div><b>${tt('Customer', 'کسٹمر')}:</b> ${h(view === 'store' ? o.customer_first : view === 'customer' ? tt('You', 'آپ') : o.customer_first)}</div></div>
      ${o.group_number ? `<div class="muted">${tt('Part of one cart', 'ایک کارٹ کا حصہ')}: ${h(o.group_number)}</div>` : ''}
      ${view !== 'store' || o.delivery_mode !== 'platform_rider' ? `<div class="muted">${tt('Address', 'پتہ')}: ${h(o.delivery_address)}</div>` : ''}
      ${itemsTable(items)}
      ${totals([
        [tt('Items', 'سامان'), o.subtotal], o.discount_amount > 0 ? [tt('Discount', 'رعایت'), -o.discount_amount] : null,
        [tt('Delivery', 'ڈیلیوری'), o.delivery_fee], [tt('Total', 'کل رقم'), o.total_amount, true],
      ])}
      <div class="row"><div><b>${tt('Payment', 'ادائیگی')}:</b> ${h(payLabel(o.payment_method))} (${h(o.payment_status === 'paid' ? tt('paid', 'ادا ہو گئی') : tt('due', 'باقی'))})</div>
        <div><b>${tt('Status', 'حالت')}:</b> ${h(String(o.status).replace(/_/g, ' '))}</div></div>
      ${o.customer_note ? `<div class="muted">${tt('Note', 'نوٹ')}: ${h(o.customer_note)}</div>` : ''}`;
  }

  private async groupBill(id: string) {
    const g = await this.db.one(
      `SELECT group_number, created_at, delivery_address, payment_method, payment_status, subtotal, delivery_fee, delivery_saving, total_amount
       FROM order_groups WHERE id = $1`, [id]);
    if (!g) throw new NotFoundException();
    const shops = (await this.db.query(
      `SELECT o.id, o.order_number, o.status, o.subtotal, o.discount_amount, o.delivery_fee, o.total_amount,
              partner_alias(COALESCE(o.original_store_id, o.store_id)) AS alias
       FROM orders o WHERE o.group_id = $1 ORDER BY o.created_at, o.order_number`, [id])).rows;
    const parts: string[] = [];
    for (const s of shops) {
      const items = (await this.db.query(
        `SELECT product_name, variant_label, quantity, unit_price, line_total FROM order_items WHERE order_id = $1 ORDER BY id`, [s.id])).rows;
      parts.push(`<h3>${h(s.alias)} <span class="muted">${h(s.order_number)} · ${h(String(s.status).replace(/_/g, ' '))}</span></h3>
        ${itemsTable(items)}${totals([[tt('Items', 'سامان'), s.subtotal], s.discount_amount > 0 ? [tt('Discount', 'رعایت'), -s.discount_amount] : null, [tt('Delivery', 'ڈیلیوری'), s.delivery_fee], [tt('This shop\'s bill', 'اس دکان کا بل'), s.total_amount, true]])}`);
    }
    return `
      ${head(tt('One cart bill', 'ایک کارٹ کا بل'), g.group_number, g.created_at)}
      <div class="muted">${tt('Address', 'پتہ')}: ${h(g.delivery_address)}</div>
      ${parts.join('')}
      <h3>${tt('All shops total', 'سب دکانوں کا جوڑ')}</h3>
      ${totals([[tt('Items', 'سامان'), g.subtotal], [tt('Delivery', 'ڈیلیوری'), g.delivery_fee], g.delivery_saving > 0 ? [tt('Delivery saving', 'ڈیلیوری میں بچت'), -g.delivery_saving] : null, [tt('One payment', 'ایک ادائیگی'), g.total_amount, true]])}
      <div><b>${tt('Payment', 'ادائیگی')}:</b> ${h(payLabel(g.payment_method))} (${h(g.payment_status === 'paid' ? tt('paid', 'ادا ہو گئی') : tt('due', 'باقی'))})</div>`;
  }

  private async bookingBill(id: string, view: View) {
    const b = await this.db.one(
      `SELECT b.booking_number, b.status, b.created_at, b.completed_at, b.description, b.address_text, b.visit_fee, b.estimate, b.final_amount,
              b.payment_method, v.name AS type_name, c.name AS category, s.store_name, partner_alias(b.store_id) AS alias,
              split_part(COALESCE(cu.full_name, 'Customer'), ' ', 1) AS customer_first
       FROM service_bookings b JOIN verticals v ON v.id = b.vertical_id LEFT JOIN categories c ON c.id = b.category_id
       LEFT JOIN stores s ON s.id = b.store_id JOIN users cu ON cu.id = b.customer_id WHERE b.id = $1`, [id]);
    if (!b) throw new NotFoundException();
    const who = b.store_name ? (view === 'customer' ? b.alias : b.store_name) : tt('Nobody has taken the job yet', 'ابھی کسی نے کام نہیں لیا');
    return `
      ${head(tt('Job bill', 'کام کا بل'), b.booking_number, b.completed_at ?? b.created_at)}
      <div class="row"><div><b>${tt('Done by', 'کام کرنے والا')}:</b> ${h(who)}</div><div><b>${tt('Customer', 'کسٹمر')}:</b> ${h(view === 'customer' ? tt('You', 'آپ') : b.customer_first)}</div></div>
      <div><b>${tt('Job', 'کام')}:</b> ${h(b.type_name)}${b.category ? ' · ' + h(b.category) : ''}</div>
      <div class="muted">${h(b.description)}</div>
      ${view !== 'store' || b.status !== 'requested' ? `<div class="muted">${tt('Address', 'پتہ')}: ${h(b.address_text)}</div>` : ''}
      ${totals([
        b.visit_fee != null ? [tt('Visit fee', 'وزٹ فیس'), b.visit_fee] : null,
        b.estimate != null && b.final_amount == null ? [tt('Estimate (not final)', 'اندازہ (پکا نہیں)'), b.estimate] : null,
        b.final_amount != null ? [tt('Total', 'کل رقم'), b.final_amount, true] : null,
      ])}
      <div class="row"><div><b>${tt('Payment', 'ادائیگی')}:</b> ${h(payLabel(b.payment_method ?? 'COD'))}</div><div><b>${tt('Status', 'حالت')}:</b> ${h(String(b.status).replace(/_/g, ' '))}</div></div>`;
  }
}

function kindOf(k: string): Kind {
  if (!KINDS.includes(k as Kind)) throw new NotFoundException();
  return k as Kind;
}
function sign(k: Kind, id: string, view: View, exp: number) {
  return createHmac('sha256', env.JWT_SECRET).update(`bill:${k}:${id}:${view}:${exp}`).digest('base64url');
}
function verify(k: Kind, id: string, view: View, exp: number, sig: string) {
  if (!Number.isFinite(exp) || exp < Date.now() / 1000) return false;
  const want = Buffer.from(sign(k, id, view, exp));
  const got = Buffer.from(String(sig));
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Everything typed by people goes through this before it reaches the page. */
function h(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
function rs(n: unknown) {
  const v = Number(n ?? 0);
  return (v < 0 ? '- ' : '') + 'Rs ' + Math.abs(v).toLocaleString('en-PK', { maximumFractionDigits: 2 });
}
function when(d: unknown) {
  return new Date(d as string).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function payLabel(m: string) {
  return ({ COD: tt('Cash on delivery', 'کیش (ڈیلیوری پر)'), JAZZCASH: 'JazzCash', EASYPAISA: 'Easypaisa', RAAST: 'Raast', CARD: 'Card' } as Record<string, string>)[m] ?? m;
}
function head(title: string, number: string, at: unknown) {
  return `<div class="top"><div><div class="brand">SAB KUCH</div><div class="muted">${h(title)}</div></div>
    <div class="right"><div><b>${h(number)}</b></div><div class="muted">${h(when(at))}</div></div></div>`;
}
function itemsTable(items: { product_name: string; variant_label: string; quantity: number; unit_price: unknown; line_total: unknown }[]) {
  if (!items.length) return `<div class="muted">${tt('No items in the bill yet.', 'ابھی کوئی چیز بل میں نہیں۔')}</div>`;
  return `<table><thead><tr><th>${tt('Item', 'چیز')}</th><th>${tt('Qty', 'تعداد')}</th><th>${tt('Price', 'قیمت')}</th><th>${tt('Amount', 'جوڑ')}</th></tr></thead><tbody>
    ${items.map((i) => `<tr><td>${h(i.product_name)}${i.variant_label ? ` <span class="muted">${h(i.variant_label)}</span>` : ''}</td>
      <td>${h(i.quantity)}</td><td>${h(rs(i.unit_price))}</td><td>${h(rs(i.line_total))}</td></tr>`).join('')}</tbody></table>`;
}
function totals(rows: ([string, unknown] | [string, unknown, boolean] | null)[]) {
  return `<table class="tot">${rows.filter(Boolean).map((r) => `<tr class="${r![2] ? 'big' : ''}"><td>${h(r![0])}</td><td>${h(rs(r![1]))}</td></tr>`).join('')}</table>`;
}
function page(body: string) {
  return `<!doctype html><html lang="${currentLang()}" dir="${currentLang() === 'ur' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SAB KUCH bill</title><style>
body{font-family:system-ui,Segoe UI,Arial,sans-serif;color:#222;margin:0;background:#f4f1f6}
.paper{max-width:720px;margin:16px auto;background:#fff;padding:22px;border-radius:12px;box-shadow:0 2px 12px #0001}
.top{display:flex;justify-content:space-between;gap:12px;border-bottom:2px solid #5b2a6e;padding-bottom:10px;margin-bottom:12px}
.brand{font-size:24px;font-weight:800;color:#5b2a6e}.right{text-align:end}.muted{color:#666;font-size:14px}
.row{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:6px 0}
table{width:100%;border-collapse:collapse;margin:10px 0}th,td{text-align:start;padding:6px 4px;border-bottom:1px solid #eee;font-size:14px}
th{background:#f6f0f8}.tot td:last-child{text-align:end}.tot{max-width:340px;margin-inline-start:auto}.big td{font-weight:800;font-size:16px;border-top:2px solid #222}
h3{margin:18px 0 4px;font-size:16px}.bar{text-align:center;margin:14px}
button{background:#5b2a6e;color:#fff;border:0;border-radius:10px;padding:12px 22px;font-size:16px;font-weight:700;cursor:pointer}
.foot{margin-top:16px;font-size:12px;color:#777;text-align:center}
@media print{body{background:#fff}.paper{box-shadow:none;margin:0;max-width:none}.bar{display:none}}
</style></head><body>
<div class="bar"><button id="p" type="button">${tt('Print / save PDF', 'پرنٹ / پی ڈی ایف محفوظ کریں')}</button></div>
<div class="paper">${body}<div class="foot">${tt('Thank you!', 'شکریہ!')} SAB KUCH</div></div>
<script>${BILL_SCRIPT}</script></body></html>`;
}
