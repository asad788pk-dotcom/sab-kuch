import type { AuthUser, Role } from './auth.types';

/**
 * Who may do what in the admin panel (least privilege). The panel hides what a role can't use,
 * but the API is what enforces it: every admin endpoint names one permission (@Perm).
 *
 *   super_admin  owner: everything, plus staff accounts
 *   admin        everything except staff accounts
 *   ops          back office: registrations and edits, orders, prescriptions, read money screens
 *   support      call center: look up orders / prescriptions / people (numbers masked), notes, cancel, escalate
 */
export const PERMISSIONS = [
  'dashboard.view',   // today's numbers
  'orders.view',      // order lists and details, notes
  'orders.act',       // add note / escalate / cancel an order that has not left the shop
  'rx.view',          // prescriptions list and "who got it"
  'people.view',      // customers, riders, stores, applications (read)
  'people.edit',      // register / edit people and shops, upload documents
  'kyc.decide',       // approve or reject shops and riders
  'users.block',      // close or reopen a login
  'settings.manage',  // categories on/off, commission, minimum order
  'zones.manage',     // delivery zones and fees
  'finance.view',     // payouts sheet, rider cash board
  'finance.act',      // generate / approve / mark paid payouts, verify cash deposits, rider cash limits
  'audit.view',       // audit log
  'staff.manage',     // staff accounts, roles, reset password / authenticator
] as const;
export type Perm = (typeof PERMISSIONS)[number];

export const STAFF_ROLES = ['super_admin', 'admin', 'ops', 'support'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
export const isStaffRole = (r: unknown): r is StaffRole => STAFF_ROLES.includes(r as StaffRole);

const ALL = [...PERMISSIONS];
export const ROLE_PERMS: Record<StaffRole, readonly Perm[]> = {
  super_admin: ALL,
  admin: ALL.filter((p) => p !== 'staff.manage'),
  ops: ['dashboard.view', 'orders.view', 'orders.act', 'rx.view', 'people.view', 'people.edit', 'finance.view'],
  support: ['dashboard.view', 'orders.view', 'orders.act', 'rx.view', 'people.view'],
};

/** Roles whose answers show phone / CNIC numbers masked (0300****567) and no identity documents. */
export const MASKED_ROLES: readonly Role[] = ['support'];

/**
 * True only for a staff login made with password + authenticator code (amr = 'mfa').
 * A token from the SMS-code login never carries a staff role, so it can't reach admin endpoints.
 */
export function can(u: AuthUser | undefined, p: Perm): boolean {
  return !!u && u.amr === 'mfa' && isStaffRole(u.role) && ROLE_PERMS[u.role].includes(p);
}
