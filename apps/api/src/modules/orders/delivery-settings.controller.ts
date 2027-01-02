import { BadRequestException, Body, Controller, Get, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Perm, Roles } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { audit } from '../backoffice/util';
import { platformRidersOn } from './delivery-switch';

const Body_ = z.object({ platformRiders: z.boolean() });

/**
 * Pilot switch for SAB KUCH's own riders (see delivery-switch.ts).
 *   GET  /delivery-settings?store=<id>   shop panel: is the switch on, and does this shop have its own riders
 *   GET  /admin/delivery-settings        admin Riders tab
 *   PUT  /admin/delivery-settings        admin: turn SAB KUCH riders on or off (logged)
 */
@Controller()
export class DeliverySettingsController {
  constructor(private db: DatabaseService) {}

  @Roles('vendor') @Get('delivery-settings')
  async forStore(@Query('store') store: string | undefined, @CurrentUser() u: AuthUser) {
    const platformRiders = await platformRidersOn(this.db);
    let ownRiders: boolean | null = null;
    if (store && u.storeIds?.includes(store)) {
      const s = await this.db.one(`SELECT has_own_riders FROM stores WHERE id = $1`, [store]);
      ownRiders = !!s?.has_own_riders;
    }
    return { platformRiders, ownRiders };
  }

  @Perm('people.view') @Get('admin/delivery-settings')
  async get() {
    const waiting = await this.db.one(
      `SELECT count(*)::int AS n FROM orders WHERE status IN ('accepted', 'ready_for_pickup') AND rider_id IS NULL AND delivery_mode = 'platform_rider'`);
    return { platformRiders: await platformRidersOn(this.db), waitingForRider: waiting?.n ?? 0 };
  }

  @Perm('settings.manage') @Put('admin/delivery-settings')
  async save(@Body() raw: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const r = Body_.safeParse(raw);
    if (!r.success) throw new BadRequestException('platformRiders: true / false');
    const before = await platformRidersOn(this.db);
    await this.db.query(
      `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('delivery', $1::jsonb, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = app_settings.value || $1::jsonb, updated_by = $2, updated_at = NOW()`,
      [JSON.stringify({ platformRiders: r.data.platformRiders }), u.sub]);
    await audit(this.db, null, u.sub, 'delivery.platform_riders', 'setting', 'delivery', { platformRiders: before }, r.data, req.ip);
    return { ok: true, platformRiders: r.data.platformRiders };
  }
}
