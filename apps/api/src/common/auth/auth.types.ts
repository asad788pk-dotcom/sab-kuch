export type Role = 'customer' | 'vendor' | 'rider' | 'admin' | 'super_admin';

export interface AuthUser {
  sub: string; // users.id
  role: Role;
  storeIds?: string[]; // vendor / pharmacist: stores they can act for
  pharmacistStoreIds?: string[]; // subset where they are a registered pharmacist
  riderId?: string; // rider
  cityId?: number;
}
