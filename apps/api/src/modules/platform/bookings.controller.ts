import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { assertStoreAccess } from '../../common/auth/auth.guard';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Perm, Roles } from '../../common/auth/decorators';
import { can } from '../../common/auth/permissions';
import { BookingsService } from './bookings.service';
import { lat, lng, money, optional, parse, trim } from './platform.util';
import { t as tt } from '../../common/i18n';

const NewBooking = z.object({
  typeSlug: trim(60).min(2),
  categoryId: z.coerce.number().int().optional(),
  storeId: z.string().uuid().optional(),             // a provider the customer picked himself
  cityId: z.coerce.number().int().optional(),
  addressText: trim(300).min(5, tt('Enter the address', 'پتہ لکھیں')),
  lat, lng,
  preferredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, tt('Choose a date', 'تاریخ چنیں')),
  timeSlot: z.enum(['asap', 'morning', 'afternoon', 'evening']).default('asap'),
  description: trim(1000).min(5, tt('Describe the job in a bit more detail (what is broken)', 'کام تھوڑا تفصیل سے لکھیں (کیا خراب ہے)')),
});
const Accept = z.object({
  visitFee: z.preprocess((v) => (v === '' || v == null ? undefined : v), money.optional()),
  estimate: z.preprocess((v) => (v === '' || v == null ? undefined : v), money.optional()),
  note: optional(300),
});
const Reason = z.object({ reason: optional(300) });

/** Service bookings: customer app (book, follow, cancel), partner panel (take a job, go, finish), office. */
@Controller()
export class BookingsController {
  constructor(private bookings: BookingsService) {}

  // ------------------------------------------------------------------ customer app
  @Roles('customer') @Post('bookings')
  create(@Body() body: unknown, @CurrentUser() u: AuthUser) {
    const b = parse(NewBooking, body);
    return this.bookings.create(u.sub, b, b.cityId ?? u.cityId ?? undefined);
  }

  @Roles('customer') @Get('bookings/mine')
  mine(@CurrentUser() u: AuthUser) { return this.bookings.mine(u.sub); }

  @Get('bookings/:id')
  detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.bookings.detail(id, { userId: u.sub, storeIds: u.storeIds ?? [], staff: can(u, 'orders.view') });
  }

  @Roles('customer') @Post('bookings/:id/cancel')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    return this.bookings.cancelByCustomer(u.sub, id, parse(Reason, body ?? {}).reason);
  }

  // ------------------------------------------------------------------ provider (partner panel)
  @Roles('vendor') @Get('provider/:storeId/bookings/open')
  open(@Param('storeId', ParseUUIDPipe) storeId: string, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    return this.bookings.openFor(storeId);
  }

  @Roles('vendor') @Get('provider/:storeId/bookings')
  jobs(@Param('storeId', ParseUUIDPipe) storeId: string, @Query('all') all: string | undefined, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    return this.bookings.forStore(storeId, all === '1');
  }

  @Roles('vendor') @Post('provider/:storeId/bookings/:id/accept')
  accept(@Param('storeId', ParseUUIDPipe) storeId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    return this.bookings.accept(storeId, u.sub, id, parse(Accept, body ?? {}));
  }

  @Roles('vendor') @Post('provider/:storeId/bookings/:id/decline')
  decline(@Param('storeId', ParseUUIDPipe) storeId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    return this.bookings.decline(storeId, id);
  }

  @Roles('vendor') @Post('provider/:storeId/bookings/:id/status')
  move(@Param('storeId', ParseUUIDPipe) storeId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    const b = parse(z.object({ status: z.enum(['on_the_way', 'started']) }), body);
    return this.bookings.move(storeId, u.sub, id, b.status);
  }

  @Roles('vendor') @Post('provider/:storeId/bookings/:id/release')
  release(@Param('storeId', ParseUUIDPipe) storeId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    return this.bookings.release(storeId, u.sub, id, parse(Reason, body ?? {}).reason);
  }

  @Roles('vendor') @Post('provider/:storeId/bookings/:id/complete')
  complete(@Param('storeId', ParseUUIDPipe) storeId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    const b = parse(z.object({
      finalAmount: z.coerce.number().min(0).max(5_000_000),
      code: z.string().trim().regex(/^\d{4}$/, tt('Enter the customer\'s 4-digit code', 'کسٹمر کا 4 ہندسوں کا کوڈ لکھیں')),
    }), body);
    return this.bookings.complete(storeId, u.sub, id, b.finalAmount, b.code);
  }

  // ------------------------------------------------------------------ office
  @Perm('orders.view') @Get('admin/bookings')
  adminList(@Query('status') status?: string, @Query('q') q?: string, @CurrentUser() me?: AuthUser) { return this.bookings.adminList(status, q, me); }

  @Perm('orders.act') @Post('admin/bookings/:id/cancel')
  adminCancel(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const b = parse(z.object({ reason: trim(300).min(3, tt('Write the reason', 'وجہ لکھیں')) }), body);
    return this.bookings.adminCancel(u.sub, id, b.reason);
  }
}
