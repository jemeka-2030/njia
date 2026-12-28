import { SetMetadata } from '@nestjs/common';

export type Role = 'passenger' | 'driver' | 'support' | 'finance' | 'safety' | 'admin';

export interface AuthUser {
  userId: string;
  role: Role;
  deviceId?: string;
}

export const IS_PUBLIC = 'njia:isPublic';
export const ROLES_KEY = 'njia:roles';

/** Marks a route as reachable without a token. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Restricts a route to the given roles. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
