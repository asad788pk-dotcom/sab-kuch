import {
  BadRequestException, Body, Controller, Get, Headers, HttpCode, Injectable, Logger, NotFoundException, Param, Post, Res,
  UnauthorizedException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { createHmac } from 'crypto';
import type { Response } from 'express';
import { z } from 'zod';
import { Public } from '../../common/auth/decorators';
import { securityEvent } from '../../common/security/security-log';
import { DatabaseService } from '../../database/database.service';
import { OrdersService, type LineIn } from '../orders/orders.service';
import { BookingsService } from './bookings.service';
import { assertPublicWebhookUrl, money, optional, parse, phone, sha256, trim } from './platform.util';

const Item = z.union([
  z.object({ variantId: z.string().uuid(), quantity: z.coerce.number().int().min(1).max(999) }),
  // A line from the website's own catalog that isn't in SAB KUCH: name + the website's price.
  z.object({
    name: trim(200).min(1), quantity: z.coerce.number().int().min(1).max(999), unitPrice: money,
    unitLabel: z.preprocess((v) => (v === '' || v == null ? undefined : v), trim(60).optional()),
  }),
]);

const ExternalOrder = z.object({
  externalRef: z.preprocess((v) => (v === '' || v == null ? undefined : String(v)), trim(100).optional()),
  customer: z.object({ name: trim(120).min(2, 'Customer ka naam'), phone }),
  address: z.object({
    text: trim(300).min(5, 'Delivery ka pata'),
    lat: z.coerce.number().min(23).max(38).optional(),
    lng: z.coerce.number().min(60).max(78).optional(),
  }),
  items: z.array(Item).min(1).max(100),
  note: optional(500),
  deliveryMode: z.enum(['store_rider', 'platform_rider', 'self_pickup']).optional(),
  paymentMethod: z.literal('COD').default('COD'),
});

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/**
 * Connect a business's own website to SAB KUCH:
 *  1. API: the website sends each order to POST /v1/external/orders with header x-api-key (made in the
 *     admin or partner panel). The order lands in the partner panel like an app order; status changes go
 *     back to the website's webhook address, signed (X-SabKuch-Signature).
 *  2. No coding: the website links to (or shows in a frame) the business's SAB KUCH order page /v1/w/<code>.
 */
@Controller()
export class ExternalController {
  constructor(private db: DatabaseService, private orders: OrdersService, private bookings: BookingsService) {}

  // ------------------------------------------------------------------ API for websites
  @Public() @Post('external/orders') @HttpCode(201)
  async create(@Headers('x-api-key') key: string | undefined, @Body() body: unknown) {
    const k = await this.key(key);
    const b = parse(ExternalOrder, body);
    if (b.externalRef) {
      const dup = await this.db.one(
        `SELECT id, order_number, status, total_amount FROM orders WHERE store_id = $1 AND external_ref = $2`, [k.store_id, b.externalRef]);
      if (dup) return { duplicate: true, orderId: dup.id, orderNumber: dup.order_number, status: dup.status, total: Number(dup.total_amount) };
    }
    const lines = await this.lines(k.store_id, b.items);
    const customerId = await this.customer(b.customer.phone, b.customer.name, k.city_id);
    const order = await this.orders.createExternal(customerId, k.store_id, {
      storeId: k.store_id, addressText: b.address.text, lat: b.address.lat ?? k.lat, lng: b.address.lng ?? k.lng,
      paymentMethod: 'COD', deliveryMode: b.deliveryMode, note: b.note,
    }, lines, 'website', b.externalRef ?? null);
    await this.db.query(`UPDATE orders SET api_key_id = $2, webhook_status = status::text WHERE id = $1`, [order.id, k.id]);
    return { orderId: order.id, orderNumber: order.order_number, status: order.status, total: Number(order.total_amount) };
  }

  @Public() @Get('external/orders/:ref')
  async status(@Headers('x-api-key') key: string | undefined, @Param('ref') ref: string) {
    const k = await this.key(key);
    const o = await this.db.one(
      `SELECT id, order_number, external_ref, status, subtotal, delivery_fee, total_amount, created_at, delivered_at
       FROM orders WHERE store_id = $1 AND (external_ref = $2 OR order_number = $2)`, [k.store_id, String(ref).slice(0, 100)]);
    if (!o) throw new NotFoundException('Order nahi mila');
    return o;
  }

  /** The business's SAB KUCH catalog with item ids, so the website can send variantId lines. */
  @Public() @Get('external/catalog')
  async catalog(@Headers('x-api-key') key: string | undefined) {
    const k = await this.key(key);
    const r = await this.db.query(
      `SELECT p.id, p.name, c.name AS category, json_agg(json_build_object('variantId', v.id, 'label', v.label,
                'price', COALESCE(v.discount_price, v.price), 'inStock', (NOT v.track_stock OR v.stock_quantity > 0)) ORDER BY v.display_order) AS variants
       FROM products p JOIN product_variants v ON v.product_id = p.id AND v.is_available LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.store_id = $1 AND p.is_available AND NOT p.is_rx_only GROUP BY p.id, c.name ORDER BY c.name NULLS LAST, p.name`, [k.store_id]);
    return { store: { id: k.store_id, name: k.store_name }, products: r.rows };
  }

  // ------------------------------------------------------------------ order page (no coding needed)
  @Public() @Get('w/:code')
  async page(@Param('code') code: string, @Res() res: Response) {
    const s = await this.store(code);
    res.type('html').send(s ? await this.form(s) : this.shell('Nahi mila', '<p>Yeh order page mojood nahi.</p>'));
  }

  @Public() @Post('w/:code/order')
  async pageOrder(@Param('code') code: string, @Body() raw: Record<string, unknown>, @Res() res: Response) {
    const s = await this.store(code);
    if (!s) return res.status(404).type('html').send(this.shell('Nahi mila', '<p>Yeh order page mojood nahi.</p>'));
    const back = `<p><a href="../${esc(code)}">Wapas</a></p>`;
    try {
      if (raw?.website) throw new BadRequestException('Ghalat form'); // hidden field: only bots fill it
      const who = parse(z.object({
        name: trim(120).min(2, 'Apna naam likhein'), phone, address: trim(300).min(5, 'Pata likhein'), note: optional(500),
      }), raw);
      // Nobody proves the number on this page (no login, no SMS), so it must never put orders on a real person's
      // account: a number that already uses SAB KUCH orders from the app with its own login. A number known only from
      // earlier page orders may keep a few open at a time, so nobody can flood a shop in someone else's name.
      const known = await this.db.one(
        `SELECT id, role, is_active, (is_phone_verified OR last_login_at IS NOT NULL) AS claimed,
                (SELECT count(*) FROM orders o WHERE o.customer_id = u.id AND o.source = 'widget'
                   AND o.status NOT IN ('delivered','cancelled','rejected','returned'))::int
                + (SELECT count(*) FROM service_bookings b WHERE b.customer_id = u.id
                   AND b.status IN ('requested','accepted','on_the_way','started'))::int AS open_now
         FROM users u WHERE phone = $1`, [who.phone]);
      if (known && (known.claimed || known.role !== 'customer')) {
        throw new BadRequestException('Yeh number SAB KUCH par pehle se hai. Order SAB KUCH app mein apne login se lagayein.');
      }
      if (known && known.open_now >= 3) throw new BadRequestException('Is number ke 3 order pehle se chal rahe hain. Pehle unhein mukammal hone dein.');
      const customerId = await this.customer(who.phone, who.name, s.city_id);
      if (s.kind === 'service') {
        const b = parse(z.object({
          description: trim(1000).min(5, 'Kaam likhein'),
          preferredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tareekh chunein'),
          timeSlot: z.enum(['asap', 'morning', 'afternoon', 'evening']).default('asap'),
          categoryId: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.coerce.number().int().optional()),
        }), raw);
        const bk = await this.bookings.create(customerId, {
          typeSlug: s.type_slug, categoryId: b.categoryId, storeId: s.id, addressText: who.address, lat: s.lat, lng: s.lng,
          preferredDate: b.preferredDate, timeSlot: b.timeSlot, description: b.description,
        }, s.city_id);
        return res.type('html').send(this.shell('Shukriya', `<h2>Booking mil gayi</h2><p>Booking number: <b>${esc(bk.booking_number)}</b></p>
          <p>${esc(s.store_name)} jald aap se rabta karega. Kaam mukammal hone par yeh code provider ko dein: <b>${esc(bk.completion_code)}</b></p>
          <p>SAB KUCH app mein isi number se login karke booking dekh sakte hain.</p>`));
      }
      const items = Object.entries(raw ?? {})
        .filter(([k, v]) => k.startsWith('q_') && /^\d+$/.test(String(v)) && Number(v) > 0)
        .map(([k, v]) => ({ variantId: k.slice(2), quantity: Math.min(99, Number(v)) }))
        .filter((i) => /^[0-9a-f-]{36}$/i.test(i.variantId));
      if (!items.length) throw new BadRequestException('Kam az kam aik cheez ki tadaad likhein.');
      const lines = await this.orders.catalogLines(s.id, items);
      const order = await this.orders.createExternal(customerId, s.id, {
        storeId: s.id, addressText: who.address, lat: s.lat, lng: s.lng, paymentMethod: 'COD', note: who.note,
      }, lines, 'widget', null);
      return res.type('html').send(this.shell('Shukriya', `<h2>Order mil gaya</h2><p>Order number: <b>${esc(order.order_number)}</b></p>
        <p>Kul raqam: <b>Rs ${esc(Number(order.total_amount).toLocaleString('en-PK'))}</b> (delivery ke waqt naqd).</p>
        <p>${esc(s.store_name)} order tayyar kar raha hai. SAB KUCH app mein isi number se login karke order dekh sakte hain.</p>`));
    } catch (e: any) {
      const msg = e?.response?.message ?? e?.message ?? 'Kuch ghalat hua';
      return res.status(400).type('html').send(this.shell('Masla', `<p class="err">${esc(typeof msg === 'string' ? msg : 'Form theek se bharein')}</p>${back}`));
    }
  }

  // ------------------------------------------------------------------ internals
  private async key(raw: string | undefined) {
    if (!raw || raw.length < 20 || raw.length > 100) throw new UnauthorizedException('x-api-key header chahiye');
    const k = await this.db.one(
      `SELECT k.id, k.store_id, s.store_name, s.city_id, ST_Y(s.location::geometry) AS lat, ST_X(s.location::geometry) AS lng
       FROM business_api_keys k JOIN stores s ON s.id = k.store_id
       WHERE k.key_hash = $1 AND k.revoked_at IS NULL`, [sha256(raw)]);
    if (!k) { securityEvent('external.bad_key', undefined, raw.slice(0, 6)); throw new UnauthorizedException('API key ghalat ya band hai'); }
    await this.db.query(`UPDATE business_api_keys SET last_used_at = NOW() WHERE id = $1`, [k.id]);
    return k;
  }

  private async lines(storeId: string, items: z.infer<typeof Item>[]): Promise<LineIn[]> {
    const cat = items.filter((i): i is { variantId: string; quantity: number } => 'variantId' in i);
    const known = await this.orders.catalogLines(storeId, cat);
    const free: LineIn[] = items.filter((i) => !('variantId' in i)).map((i: any) => ({
      variantId: null, productName: i.name, variantLabel: i.unitLabel ?? '1', unitType: 'piece', unitValue: 1,
      quantity: i.quantity, unitPrice: Number(i.unitPrice),
    }));
    return [...known, ...free];
  }

  /** The person ordering from a website becomes a SAB KUCH customer (no password; they can log in later). */
  private async customer(phoneE164: string, name: string, cityId: number): Promise<string> {
    const u = await this.db.one(
      `INSERT INTO users (phone, full_name, role, city_id) VALUES ($1, $2, 'customer', $3)
       ON CONFLICT (phone) DO UPDATE SET full_name = COALESCE(users.full_name, EXCLUDED.full_name) RETURNING id, is_active`,
      [phoneE164, name, cityId]);
    if (!u.is_active) throw new BadRequestException('Is number se order nahi ho sakta. SAB KUCH office se rabta karein.');
    return u.id;
  }

  private store(code: string) {
    if (!/^[a-z0-9]{2,16}$/.test(code)) return Promise.resolve(null);
    return this.db.one(
      `SELECT s.id, s.public_code, s.store_name, s.address, s.description, s.city_id, s.is_open, s.category_ids, v.slug AS type_slug, v.kind, v.color,
              ST_Y(s.location::geometry) AS lat, ST_X(s.location::geometry) AS lng
       FROM stores s JOIN verticals v ON v.id = s.vertical_id AND v.is_active AND v.kind <> 'rx'
       WHERE s.public_code = $1 AND s.is_verified`, [code]);
  }

  private async form(s: any) {
    const today = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
    const who = `<fieldset><legend>Aap ki maloomat</legend>
      <label>Naam<input name="name" required maxlength="120"></label>
      <label>Mobile number<input name="phone" required inputmode="tel" placeholder="03xx xxxxxxx" maxlength="15"></label>
      <label>Poora pata<textarea name="address" required maxlength="300" rows="2"></textarea></label>
      <input name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true"></fieldset>`;
    let body: string;
    if (s.kind === 'service') {
      const cats = await this.db.query(
        `SELECT id, name, name_ur FROM categories WHERE id = ANY ($1::int[]) AND is_active ORDER BY display_order`, [s.category_ids ?? []]);
      body = `<fieldset><legend>Kaam</legend>
        ${cats.rowCount ? `<label>Kaam ki qisam<select name="categoryId">${cats.rows.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label>` : ''}
        <label>Kya masla hai?<textarea name="description" required minlength="5" maxlength="1000" rows="3"></textarea></label>
        <label>Tareekh<input type="date" name="preferredDate" required min="${today}" value="${today}"></label>
        <label>Waqt<select name="timeSlot"><option value="asap">Jitna jaldi ho sake</option><option value="morning">Subah</option>
          <option value="afternoon">Dopehar</option><option value="evening">Shaam</option></select></label></fieldset>
        ${who}<button>Booking bhejein</button>`;
    } else {
      const p = await this.db.query(
        `SELECT p.name, v.id, v.label, COALESCE(v.discount_price, v.price) AS price, c.name AS category
         FROM products p JOIN product_variants v ON v.product_id = p.id AND v.is_available AND (NOT v.track_stock OR v.stock_quantity > 0)
         LEFT JOIN categories c ON c.id = p.category_id
         WHERE p.store_id = $1 AND p.is_available AND NOT p.is_rx_only ORDER BY c.display_order NULLS LAST, p.name, v.display_order LIMIT 150`, [s.id]);
      if (!p.rowCount) body = '<p>Is dukaan ne abhi cheezein shamil nahi kin.</p>';
      else {
        let cat: string | null = '';
        const rows = p.rows.map((r) => {
          const head = r.category !== cat ? `<tr><th colspan="3">${esc(r.category ?? 'Deegar')}</th></tr>` : '';
          cat = r.category;
          return `${head}<tr><td>${esc(r.name)} <small>${esc(r.label)}</small></td><td>Rs ${esc(Number(r.price))}</td>
            <td><input type="number" name="q_${r.id}" min="0" max="99" value="0" aria-label="Tadaad"></td></tr>`;
        }).join('');
        body = `<table>${rows}</table>${who}
          <label>Koi hidayat (ikhtiyari)<input name="note" maxlength="500"></label>
          <p class="muted">Delivery charges aur kul raqam agle safhay par. Adaigi: delivery ke waqt naqd.</p><button>Order bhejein</button>`;
      }
    }
    return this.shell(s.store_name, `<h1>${esc(s.store_name)}</h1>
      ${s.description ? `<p class="muted">${esc(s.description)}</p>` : ''}
      ${s.is_open ? '' : '<p class="err">Abhi band hai. Order khulne par tayyar hoga.</p>'}
      <form method="post" action="${esc(s.public_code ?? '')}/order">${body}</form>`, s.color);
  }

  private shell(title: string, inner: string, color = '#E4572E') {
    const c = /^#[0-9A-Fa-f]{6}$/.test(color) ? color : '#E4572E';
    return `<!doctype html><html lang="ur"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} | SAB KUCH</title><style>
body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:0;background:#f7f5f8;color:#241b2f}
main{max-width:640px;margin:0 auto;padding:18px}h1,h2{margin:.2em 0}header{background:${c};color:#fff;padding:10px 18px;font-weight:700}
form,table{width:100%}fieldset{border:1px solid #e2dce8;border-radius:12px;margin:12px 0;padding:10px 12px;background:#fff}
label{display:block;margin:8px 0;font-size:14px}input,select,textarea{display:block;width:100%;box-sizing:border-box;margin-top:4px;padding:10px;
border:1px solid #d6cfde;border-radius:10px;font:inherit}td input{width:70px}table{border-collapse:collapse;background:#fff;border-radius:12px}
td,th{padding:8px;border-bottom:1px solid #eee;text-align:left}th{background:#faf7fc;font-size:13px}small,.muted{color:#6b6178}
button{background:${c};color:#fff;border:0;border-radius:12px;padding:14px;width:100%;font-size:16px;font-weight:700;margin-top:8px}
.err{color:#b3261e}.hp{position:absolute;left:-9999px}footer{text-align:center;color:#6b6178;font-size:12px;padding:16px}
</style></head><body><header>SAB KUCH</header><main>${inner}</main><footer>SAB KUCH ke zariye</footer></body></html>`;
  }
}

/** Tells businesses' websites when their orders move (signed with the key's webhook secret). */
@Injectable()
export class WebhookService {
  private log = new Logger(WebhookService.name);
  private busy = false;

  constructor(private db: DatabaseService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async run() {
    if (this.busy) return;
    this.busy = true;
    try {
      const r = await this.db.query(
        `SELECT o.id, o.order_number, o.external_ref, o.status::text AS status, o.total_amount, o.updated_at,
                k.webhook_url, k.webhook_secret
         FROM orders o JOIN business_api_keys k ON k.id = o.api_key_id AND k.revoked_at IS NULL AND k.webhook_url IS NOT NULL
         WHERE o.webhook_status IS DISTINCT FROM o.status::text AND o.webhook_attempts < 10
         ORDER BY o.updated_at LIMIT 50`);
      for (const o of r.rows) await this.send(o);
    } catch (e) {
      this.log.error(`webhooks: ${(e as Error).message}`);
    } finally {
      this.busy = false;
    }
  }

  private async send(o: any) {
    const body = JSON.stringify({
      event: 'order.status', orderId: o.id, orderNumber: o.order_number, externalRef: o.external_ref,
      status: o.status, total: Number(o.total_amount), at: new Date(o.updated_at).toISOString(),
    });
    const ts = Math.floor(Date.now() / 1000).toString();
    const sig = createHmac('sha256', o.webhook_secret).update(`${ts}.${body}`).digest('hex');
    let ok = false;
    try {
      await assertPublicWebhookUrl(o.webhook_url); // checked again: the address may now point somewhere else
      const res = await fetch(o.webhook_url, {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(5000),
        headers: { 'content-type': 'application/json', 'user-agent': 'SAB-KUCH-Webhook/1', 'x-sabkuch-timestamp': ts, 'x-sabkuch-signature': `sha256=${sig}` },
        body,
      });
      ok = res.status >= 200 && res.status < 300;
    } catch { ok = false; }
    await this.db.query(
      ok ? `UPDATE orders SET webhook_status = $2, webhook_attempts = 0 WHERE id = $1`
         : `UPDATE orders SET webhook_attempts = webhook_attempts + 1 WHERE id = $1`,
      ok ? [o.id, o.status] : [o.id]);
  }
}
