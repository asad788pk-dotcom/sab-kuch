import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PUBLIC_KEY, ROLES_KEY } from './decorators';
import type { AuthUser, Role } from './auth.types';

/** Global guard: JWT bearer auth + @Roles() check. Use @Public() to opt out. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector, private jwt: JwtService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;

    const req = ctx.switchToHttp().getRequest();
    const token = String(req.headers.authorization ?? '').replace(/^Bearer /, '');
    if (!token) throw new UnauthorizedException();
    try {
      req.user = this.jwt.verify<AuthUser>(token);
    } catch {
      throw new UnauthorizedException();
    }
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, targets);
    // Anyone signed in may also shop with the customer app (a rider or pharmacist ordering medicine,
    // the owner testing with their own number).
    const adminAsCustomer = !!roles?.includes('customer');
    if (roles?.length && !roles.includes(req.user.role) && req.user.role !== 'super_admin' && !adminAsCustomer) {
      throw new ForbiddenException();
    }
    return true;
  }
}

export function assertStoreAccess(user: AuthUser, storeId: string) {
  if (user.role === 'admin' || user.role === 'super_admin') return;
  if (!user.storeIds?.includes(storeId)) throw new ForbiddenException('Not your store');
}

export function assertPharmacist(user: AuthUser, storeId: string) {
  if (!user.pharmacistStoreIds?.includes(storeId)) {
    throw new ForbiddenException('Only a registered pharmacist of this store can verify prescriptions');
  }
}
