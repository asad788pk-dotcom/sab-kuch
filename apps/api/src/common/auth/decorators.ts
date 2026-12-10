import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Role, AuthUser } from './auth.types';
import type { Perm as PermName } from './permissions';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
export const PUBLIC_KEY = 'public';
/** Staff permission needed for this endpoint (see permissions.ts). Only staff logins with 2FA pass. */
export const PERM_KEY = 'perm';
export const Perm = (p: PermName) => SetMetadata(PERM_KEY, p);
export const Public = () => SetMetadata(PUBLIC_KEY, true);

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user,
);
