import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PERM_KEY, PUBLIC_KEY, ROLES_KEY } from './decorators';
import { can, type Perm } from './permissions';
import type { AuthUser, Role } from './auth.types';
import { DatabaseService } from '../../database/database.service';
import { securityEvent } from '../security/security-log';
import { currentStoreClaims, userStatus } from './active-users';
import { t as tt } from '../i18n';

/** Global guard: JWT bearer auth + @Perm() (staff, 2FA only) or @Roles() check. Use @Public() to opt out. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector, private jwt: JwtService, private db: DatabaseService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;

    const req = ctx.switchToHttp().getRequest();
    const token = String(req.headers.authorization ?? '').replace(/^Bearer /, '');
    if (!token) throw new UnauthorizedException();
    try {
      req.user = this.jwt.verify<AuthUser>(token, { algorithms: ['HS256'] });
    } catch (e) {
      // An expired token is normal (apps renew it); a token with a bad signature is someone trying to fake one.
      if ((e as Error)?.name !== 'TokenExpiredError') securityEvent('auth.bad_token', req.ip, (e as Error)?.message?.slice(0, 40));
      throw new UnauthorizedException();
    }
    const st = await userStatus(this.db, req.user.sub);
    if (!st.active) throw new UnauthorizedException(tt('This account is closed. Contact support.', 'یہ اکاؤنٹ بند ہے۔ سپورٹ سے رابطہ کریں۔'));
    // A staff session ends the moment its role is changed (demoted, removed from staff).
    if (req.user.amr === 'mfa' && st.role !== req.user.role) throw new UnauthorizedException(tt('Your role has changed. Log in again.', 'آپ کا رول بدل گیا۔ دوبارہ لاگ ان کریں۔'));
    // Store and pharmacist rights in an app token are checked against the database, so someone removed
    // from a store loses them at once rather than when the token runs out.
    if (req.user.amr !== 'mfa') Object.assign(req.user, await currentStoreClaims(this.db, req.user));

    const perm = this.reflector.getAllAndOverride<Perm>(PERM_KEY, targets);
    if (perm) {
      if (!can(req.user, perm)) {
        securityEvent('auth.no_permission', req.ip, `${req.user.role}/${req.user.amr ?? 'otp'} -> ${perm} ${req.method} ${String(req.route?.path ?? req.path).slice(0, 60)}`);
        throw new ForbiddenException(tt('No permission for this.', 'اس کام کی اجازت نہیں۔'));
      }
      return true;
    }
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, targets);
    // Anyone signed in may also shop with the customer app (a rider or pharmacist ordering medicine,
    // the owner testing with their own number).
    const adminAsCustomer = !!roles?.includes('customer');
    if (roles?.length && !roles.includes(req.user.role) && req.user.role !== 'super_admin' && !adminAsCustomer) {
      securityEvent('auth.wrong_role', req.ip, `${req.user.role} -> ${req.method} ${String(req.route?.path ?? req.path).slice(0, 60)}`);
      throw new ForbiddenException();
    }
    return true;
  }
}

export function assertStoreAccess(user: AuthUser, storeId: string) {
  if (user.amr === 'mfa' && (user.role === 'admin' || user.role === 'super_admin')) return;
  if (!user.storeIds?.includes(storeId)) throw new ForbiddenException('Not your store');
}

export function assertPharmacist(user: AuthUser, storeId: string) {
  if (!user.pharmacistStoreIds?.includes(storeId)) {
    throw new ForbiddenException('Only a registered pharmacist of this store can verify prescriptions');
  }
}
