import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Roles } from '../../common/auth/decorators';
import { enabledPaymentMethods, ONLY_COD_MESSAGE } from '../payments/payments.controller';
import { GroupCheckoutService } from './group-checkout.service';

const At = z.object({ lat: z.coerce.number().min(23).max(38), lng: z.coerce.number().min(60).max(78) });
const Edits = z.array(z.object({ id: z.string().uuid(), quantity: z.number().int().min(0).max(500) })).max(40).optional();
const Place = z.object({
  addressText: z.string().min(5).max(500),
  lat: z.number().min(23).max(38),   // Pakistan bounding box
  lng: z.number().min(60).max(78),
  paymentMethod: z.enum(['COD', 'JAZZCASH', 'EASYPAISA', 'RAAST', 'CARD']),
  note: z.string().max(300).optional(),
  /** Which parts of the cart to order now ('shop:<id>', 'rx:<quotationId>'); empty = all. */
  parts: z.array(z.string().regex(/^(shop|rx):[0-9a-f-]{36}$/)).max(20).optional(),
});

/**
 * One cart for all shops ("Meri cart"): every shop's cart and the prescription bills the customer kept,
 * ordered together and paid once. Each shop still gets its own bill (sub-order) and its own account entry.
 */
@Roles('customer')
@Controller()
export class GroupCheckoutController {
  constructor(private groups: GroupCheckoutService) {}

  /** GET /basket?lat&lng : the whole cart; with an address, delivery per shop and the one total. */
  @Get('basket')
  async basket(@Query() q: Record<string, string>, @CurrentUser() u: AuthUser) {
    const at = q.lat && q.lng ? At.parse(q) : undefined;
    return GroupCheckoutService.publicBasket(await this.groups.basket(u.sub, at));
  }

  /** PUT /basket/quotations/:id { items? } : keep a pharmacist's bill in the cart, to pay with the other shops. */
  @Put('basket/quotations/:id')
  addQuotation(@Param('id', ParseUUIDPipe) id: string, @Body() raw: unknown, @CurrentUser() u: AuthUser) {
    const b = z.object({ items: Edits }).parse(raw ?? {});
    return this.groups.addQuotation(u.sub, id, b.items);
  }

  @Delete('basket/quotations/:id')
  removeQuotation(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.groups.removeQuotation(u.sub, id);
  }

  /** POST /basket/checkout : one order for all shops, one payment. */
  @Post('basket/checkout')
  checkout(@Body() raw: unknown, @CurrentUser() u: AuthUser) {
    const b = Place.parse(raw);
    if (!enabledPaymentMethods().includes(b.paymentMethod)) throw new BadRequestException(ONLY_COD_MESSAGE);
    return this.groups.place(u.sub, b);
  }

  @Get('order-groups/mine')
  mine(@CurrentUser() u: AuthUser) {
    return this.groups.mine(u.sub);
  }

  @Get('order-groups/:id')
  view(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.groups.view(u.sub, id);
  }

  @Post('order-groups/:id/cancel')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() raw: unknown, @CurrentUser() u: AuthUser) {
    const b = z.object({ reason: z.string().trim().max(300).optional() }).parse(raw ?? {});
    return this.groups.cancel(u.sub, id, b.reason);
  }
}
