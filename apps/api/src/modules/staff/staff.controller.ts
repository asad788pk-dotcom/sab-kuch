import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param,
  ParseUUIDPipe, Patch, Post, Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { forgetUser } from '../../common/auth/active-users';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Perm, Public } from '../../common/auth/decorators';
import { ASSIGNABLE_ROLES, ROLE_PERMS, STAFF_ROLE_LIST } from '../../common/auth/permissions';
import { DatabaseService } from '../../database/database.service';
import { AuthService, normalisePkPhone } from '../auth/auth.service';
import { RealtimeService } from '../realtime/realtime.service';
import { StaffAuthService } from './staff-auth.service';

const phone = z.string().trim().max(20);
const Login = z.object({ phone, password: z.string().min(1).max(200) });
const Totp = z.object({ ticket: z.string().min(10).max(2000), code: z.string().trim().regex(/^\d{6}$/, '6 hindsay likhein') });
const Setup = z.object({ phone, code: z.string().trim().regex(/^\d{6}$/), password: z.string().max(200) });
const NewPw = z.object({ ticket: z.string().min(10).max(2000), newPassword: z.string().max(200) });
const ChangePw = z.object({ oldPassword: z.string().max(200), newPassword: z.string().max(200) });
/** super_admin is only given by ADMIN_PHONE on the server, never from the panel. */
const AssignableRole = z.enum(ASSIGNABLE_ROLES);
const NewStaff = z.object({
  phone: z.string().transform((v, ctx) => {
    try { return normalisePkPhone(v); } catch { ctx.addIssue({ code: 'custom', message: 'Mobile number theek nahi (03xx xxxxxxx)' }); return z.NEVER; }
  }),
  fullName: z.string().trim().min(2).max(80),
  role: AssignableRole,
});
const EditStaff = z.object({ role: AssignableRole.optional(), isActive: z.boolean().optional(), remove: z.literal(true).optional() });

/** Admin-panel login (public part) and the signed-in staff member's own account. */
@Controller('staff')
export class StaffAuthController {
  constructor(private s: StaffAuthService, private auth: AuthService) {}

  @Public() @Post('login')
  login(@Body() b: unknown, @Req() req: Request) {
    const x = Login.parse(b);
    return this.s.login(x.phone, x.password, req.ip);
  }

  @Public() @Post('login/totp')
  totp(@Body() b: unknown, @Req() req: Request) {
    const x = Totp.parse(b);
    return this.s.totp(x.ticket, x.code, req.ip);
  }

  @Public() @Post('login/new-password')
  newPassword(@Body() b: unknown, @Req() req: Request) {
    const x = NewPw.parse(b);
    return this.s.newPassword(x.ticket, x.newPassword, req.ip);
  }

  @Public() @Post('setup/code')
  setupCode(@Body() b: unknown, @Req() req: Request) {
    return this.s.setupCode(z.object({ phone }).parse(b).phone, req.ip);
  }

  @Public() @Post('setup')
  setup(@Body() b: unknown, @Req() req: Request) {
    const x = Setup.parse(b);
    return this.s.setup(x.phone, x.code, x.password, req.ip);
  }

  @Public() @Post('logout')
  logout(@Body() b: { refreshToken?: unknown } | undefined) {
    return this.auth.revoke(b?.refreshToken);
  }

  @Perm('dashboard.view') @Get('me')
  me(@CurrentUser() u: AuthUser) {
    return this.s.me(u.sub);
  }

  @Perm('dashboard.view') @Post('password')
  password(@Body() b: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const x = ChangePw.parse(b);
    return this.s.changePassword(u.sub, x.oldPassword, x.newPassword, req.ip);
  }
}

/** Owner only (staff.manage): who works in the panel, with which role. */
@Controller('admin/staff')
export class StaffAdminController {
  constructor(private db: DatabaseService, private rt: RealtimeService, private staffAuth: StaffAuthService) {}

  @Perm('staff.manage') @Get()
  async list() {
    const r = await this.db.query(
      `SELECT u.id, u.full_name, u.phone, u.role, u.is_active, u.created_at,
              c.password_hash IS NOT NULL AS has_password, COALESCE(c.totp_enabled, FALSE) AS has_2fa,
              c.locked_until > NOW() AS locked, c.locked_until, c.last_login_at, host(c.last_login_ip) AS last_login_ip
       FROM users u LEFT JOIN staff_credentials c ON c.user_id = u.id
       WHERE u.role::text IN ('super_admin','admin','ops','support','accounts','logistics','marketing')
       ORDER BY u.role, u.full_name`);
    return { staff: r.rows, matrix: ROLE_PERMS };
  }

  /** Add a staff member (or give an existing customer number a staff role). They do the first-time setup themselves. */
  @Perm('staff.manage') @Post()
  async add(@Body() b: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const a = NewStaff.parse(b);
    const out = await this.db.tx(async (c) => {
      const ex = await this.db.one(`SELECT id, role FROM users WHERE phone = $1 FOR UPDATE`, [a.phone], c);
      if (ex && ex.role !== 'customer') {
        throw new ConflictException(`Yeh number pehle se ${ex.role} account hai. Staff ke liye alag number dein.`);
      }
      const row = ex
        ? await this.db.one(`UPDATE users SET role = $2, full_name = COALESCE(full_name, $3), updated_at = NOW() WHERE id = $1 RETURNING id`, [ex.id, a.role, a.fullName], c)
        : await this.db.one(`INSERT INTO users (phone, full_name, role, city_id) VALUES ($1, $2, $3, $4) RETURNING id`, [a.phone, a.fullName, a.role, u.cityId ?? 1], c);
      await this.audit(c, u.sub, 'staff.add', row.id, null, { role: a.role, phone: a.phone.slice(0, 6) + '***' }, req.ip);
      return row;
    });
    forgetUser(out.id);
    return { id: out.id, next: 'Ab "Ek dafa ka password" dabayein aur woh password staff ko khud batayein. Pehli login par woh apna password aur authenticator lagayega.' };
  }

  @Perm('staff.manage') @Patch(':id')
  async edit(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const e = EditStaff.parse(b);
    if (id === u.sub) throw new BadRequestException('Apna hi role ya login yahan nahi badal sakte.');
    await this.db.tx(async (c) => {
      const before = await this.db.one(`SELECT role, is_active FROM users WHERE id = $1 FOR UPDATE`, [id], c);
      if (!before || !STAFF_ROLE_LIST.includes(before.role)) throw new NotFoundException();
      if (before.role === 'super_admin') throw new ForbiddenException('Owner (super admin) ko yahan se nahi badla ja sakta.');
      const role = e.remove ? 'customer' : e.role ?? before.role;
      const active = e.isActive ?? before.is_active;
      await this.db.query(`UPDATE users SET role = $2, is_active = $3, updated_at = NOW() WHERE id = $1`, [id, role, active], c);
      if (e.remove) await this.db.query(`DELETE FROM staff_credentials WHERE user_id = $1`, [id], c);
      if (role !== before.role || !active) {
        await this.db.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND kind = 'staff' AND revoked_at IS NULL`, [id], c);
      }
      await this.audit(c, u.sub, e.remove ? 'staff.remove' : 'staff.update', id, before, { role, is_active: active }, req.ip);
    });
    forgetUser(id);
    this.rt.disconnectUser(id);
    return { ok: true };
  }

  /** Forgot password / lost phone: clears password + authenticator; the person does the first-time setup again. */
  @Perm('staff.manage') @Post(':id/reset')
  async reset(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Req() req: Request) {
    if (id === u.sub) throw new BadRequestException('Apna reset server par scripts/staff-reset.js se karein.');
    await this.db.tx(async (c) => {
      const t = await this.db.one(`SELECT role FROM users WHERE id = $1`, [id], c);
      if (!t || !(ASSIGNABLE_ROLES as readonly string[]).includes(t.role)) throw new NotFoundException();
      await this.db.query(`DELETE FROM staff_credentials WHERE user_id = $1`, [id], c);
      await this.db.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND kind = 'staff' AND revoked_at IS NULL`, [id], c);
      await this.audit(c, u.sub, 'staff.reset', id, null, {}, req.ip);
    });
    this.rt.disconnectUser(id);
    return { ok: true };
  }

  /**
   * One-time password for a staff member: shown once here, never stored readable. At first login they choose
   * their own password and scan the authenticator QR. Works without any SMS (local testing, new staff, forgotten password).
   */
  @Perm('staff.manage') @Post(':id/one-time-password')
  async oneTime(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Req() req: Request) {
    if (id === u.sub) throw new BadRequestException('Apna password "Mera account" se badlein.');
    const t = await this.db.one(`SELECT role, is_active FROM users WHERE id = $1`, [id]);
    if (!t || !(ASSIGNABLE_ROLES as readonly string[]).includes(t.role)) throw new NotFoundException();
    if (!t.is_active) throw new BadRequestException('Pehle is staff ka login khol dein.');
    const pw = await this.staffAuth.oneTimePassword(id);
    await this.db.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND kind = 'staff' AND revoked_at IS NULL`, [id]);
    await this.db.tx((c) => this.audit(c, u.sub, 'staff.one_time_password', id, null, {}, req.ip));
    this.rt.disconnectUser(id);
    forgetUser(id);
    return { oneTimePassword: pw, note: 'Yeh password sirf ek dafa dikhaya ja raha hai. Staff ko khud batayein (WhatsApp par na bhejein).' };
  }

  private audit(c: import('pg').PoolClient, actor: string, action: string, id: string, before: unknown, after: unknown, ip?: string) {
    return this.db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, before, after, ip) VALUES ($1,$2,'staff',$3,$4,$5,$6::inet)`,
      [actor, action, id, before, after, ip ?? null], c);
  }
}
