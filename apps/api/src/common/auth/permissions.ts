import type { AuthUser, Role } from './auth.types';

/**
 * Who may do what in the admin panel (least privilege). The panel hides what a role can't use,
 * but the API is what enforces it: every admin endpoint names one permission (@Perm).
 *
 *   super_admin  owner (Maalik): everything, plus staff accounts
 *   admin        manager: everything except staff accounts
 *   ops          back office: registrations and edits, orders, prescriptions, read money screens
 *   support      call center: complaints, look up orders / prescriptions / people (numbers masked), notes, cancel
 *   accounts     accounts: payouts, collections, ledgers, commission plans, sheets (no registrations)
 *   logistics    riders and deliveries: rider ledgers, order trail, zones, rider cash board, complaints
 *   marketing    numbers on the dashboard, email / Facebook / WhatsApp switches (numbers masked, no money)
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
  'commission.manage',// commission plans (per business type / per business)
  'ledger.view',      // rider and business ledgers, one-click order trail
  'tickets.view',     // complaint / call center tickets
  'tickets.act',      // open, reply, assign, close tickets; see one phone number for a call (logged)
  'export.run',       // one-click sheets (CSV / Excel)
  'integrations.manage', // email, Facebook page, WhatsApp, SMS switches
  'bank.view',        // whole bank / wallet account numbers (payout sheet, "Poora number"), set a payout account; every look is logged
] as const;
export type Perm = (typeof PERMISSIONS)[number];

export const STAFF_ROLES = ['super_admin', 'admin', 'ops', 'support', 'accounts', 'logistics', 'marketing'] as const;
/** Roles the owner can give from the Staff tab (super_admin only comes from ADMIN_PHONE / ADMIN-PASSWORD on the server). */
export const ASSIGNABLE_ROLES = ['admin', 'ops', 'support', 'accounts', 'logistics', 'marketing'] as const;
/** For SQL: `role::text = ANY($n)`. */
export const STAFF_ROLE_LIST: string[] = [...STAFF_ROLES];
export type StaffRole = (typeof STAFF_ROLES)[number];
export const isStaffRole = (r: unknown): r is StaffRole => STAFF_ROLES.includes(r as StaffRole);

const ALL = [...PERMISSIONS];
export const ROLE_PERMS: Record<StaffRole, readonly Perm[]> = {
  super_admin: ALL,
  admin: ALL.filter((p) => p !== 'staff.manage'),
  ops: ['dashboard.view', 'orders.view', 'orders.act', 'rx.view', 'people.view', 'people.edit', 'finance.view',
        'ledger.view', 'tickets.view', 'tickets.act', 'export.run'],
  support: ['dashboard.view', 'orders.view', 'orders.act', 'rx.view', 'people.view', 'tickets.view', 'tickets.act'],
  accounts: ['dashboard.view', 'orders.view', 'people.view', 'finance.view', 'finance.act', 'commission.manage',
             'ledger.view', 'export.run', 'tickets.view', 'bank.view'],
  logistics: ['dashboard.view', 'orders.view', 'orders.act', 'people.view', 'zones.manage', 'ledger.view',
              'tickets.view', 'tickets.act', 'export.run'],
  marketing: ['dashboard.view', 'integrations.manage'],
};

/** Roles whose answers show phone / CNIC numbers masked (0300****567) and no identity documents. */
export const MASKED_ROLES: readonly Role[] = ['support', 'marketing'];
/** Staff who see whole CNIC numbers (they check and approve registrations). Every other staff role sees them masked. */
export const CNIC_FULL_ROLES: readonly Role[] = ['super_admin', 'admin', 'ops'];

/**
 * True only for a staff login made with password + authenticator code (amr = 'mfa').
 * A token from the SMS-code login never carries a staff role, so it can't reach admin endpoints.
 */
export function can(u: AuthUser | undefined, p: Perm): boolean {
  return !!u && u.amr === 'mfa' && isStaffRole(u.role) && ROLE_PERMS[u.role].includes(p);
}
