import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Roles } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { t as tt } from '../../common/i18n';

const SetItem = z.object({ variantId: z.string().uuid(), quantity: z.number().int().min(0).max(99) });

/** One cart per (customer, store). Stock is only checked softly here; it's deducted at checkout. */
@Roles('customer')
@Controller('carts')
export class CartController {
  constructor(private db: DatabaseService) {}

  @Get(':storeId')
  async get(@Param('storeId', ParseUUIDPipe) storeId: string, @CurrentUser() u: AuthUser) {
    const r = await this.db.query(
      `SELECT ci.variant_id, ci.quantity, p.name, v.label, v.price, COALESCE(v.discount_price, v.price) AS unit_price,
              (NOT v.track_stock OR v.stock_quantity >= ci.quantity) AS in_stock
       FROM carts c JOIN cart_items ci ON ci.cart_id = c.id
       JOIN product_variants v ON v.id = ci.variant_id JOIN products p ON p.id = v.product_id
       WHERE c.customer_id = $1 AND c.store_id = $2`, [u.sub, storeId]);
    const subtotal = r.rows.reduce((s, i) => s + Number(i.unit_price) * i.quantity, 0);
    return { items: r.rows, subtotal };
  }

  /** PUT /carts/:storeId/items { variantId, quantity }  (quantity 0 removes) */
  @Put(':storeId/items')
  async setItem(@Param('storeId', ParseUUIDPipe) storeId: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const b = SetItem.parse(body);
    return this.db.tx(async (c) => {
      const v = await this.db.one(
        `SELECT p.store_id, p.is_rx_only FROM product_variants v JOIN products p ON p.id = v.product_id
         WHERE v.id = $1 AND v.is_available AND p.is_available`, [b.variantId], c);
      if (!v || v.store_id !== storeId) throw new BadRequestException(tt('This item is not sold at this shop.', 'یہ چیز اس دکان پر نہیں ملتی۔'));
      if (v.is_rx_only) throw new BadRequestException(tt('This medicine needs a prescription. Upload the prescription.', 'یہ دوا صرف نسخے پر ملتی ہے۔ نسخہ اپ لوڈ کریں۔'));
      const cart = await this.db.one(
        `INSERT INTO carts (customer_id, store_id) VALUES ($1, $2)
         ON CONFLICT (customer_id, store_id) DO UPDATE SET updated_at = NOW() RETURNING id`, [u.sub, storeId], c);
      if (b.quantity === 0) {
        await this.db.query(`DELETE FROM cart_items WHERE cart_id = $1 AND variant_id = $2`, [cart.id, b.variantId], c);
      } else {
        await this.db.query(
          `INSERT INTO cart_items (cart_id, variant_id, quantity) VALUES ($1,$2,$3)
           ON CONFLICT (cart_id, variant_id) DO UPDATE SET quantity = EXCLUDED.quantity`, [cart.id, b.variantId, b.quantity], c);
      }
      return { ok: true };
    });
  }

  @Delete(':storeId')
  async clear(@Param('storeId', ParseUUIDPipe) storeId: string, @CurrentUser() u: AuthUser) {
    await this.db.query(`DELETE FROM carts WHERE customer_id = $1 AND store_id = $2`, [u.sub, storeId]);
    return { ok: true };
  }
}
