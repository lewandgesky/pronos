import type { AdminRole } from '@pronostics/shared';
import type { AdminDb, AdminSession } from './ports.ts';

/**
 * INV-14: the single admin guard. Every admin action goes through `guard`, never through ad hoc
 * checks. Order: session -> session limits -> MFA (aal2) -> role.
 */

/** §8.3 module -> roles. Modules of later milestones are declared now so the policy is fixed. */
export const MODULE_ROLES = {
  tips: ['super_admin', 'editor'],
  sections: ['super_admin'],
  subscribers: ['super_admin', 'support'],
  subscribersSensitive: ['super_admin'],
  paymentsRead: ['super_admin', 'support'],
  payments: ['super_admin'],
  promoCodes: ['super_admin'],
  commissions: ['super_admin'],
  notifications: ['super_admin', 'editor'],
  settings: ['super_admin'],
  dashboard: ['super_admin', 'support'],
  audit: ['super_admin'],
} as const satisfies Record<string, readonly AdminRole[]>;
export type AdminModule = keyof typeof MODULE_ROLES;

/** §10: admin session of 8 hours, sign-out after 30 minutes of inactivity. */
export const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;
export const INACTIVITY_LIMIT_MS = 30 * 60 * 1000;

export interface GuardedAdmin {
  userId: string;
  role: AdminRole;
  aal: 'aal2';
}

export type GuardFailure = {
  ok: false;
  status: 401 | 403;
  code: 'unauthenticated' | 'session_expired' | 'mfa_required' | 'forbidden';
};
export type GuardResult = { ok: true; admin: GuardedAdmin } | GuardFailure;

export async function guard(
  module: AdminModule,
  session: AdminSession | null,
  db: Pick<AdminDb, 'getAdminRole'>,
  now: number,
): Promise<GuardResult> {
  if (!session) return { ok: false, status: 401, code: 'unauthenticated' };
  if (now - session.authenticatedAt > SESSION_MAX_AGE_MS) {
    return { ok: false, status: 401, code: 'session_expired' };
  }
  if (session.lastActivityAt !== null && now - session.lastActivityAt > INACTIVITY_LIMIT_MS) {
    return { ok: false, status: 401, code: 'session_expired' };
  }
  if (session.aal !== 'aal2') return { ok: false, status: 403, code: 'mfa_required' };

  const role = await db.getAdminRole(session.userId);
  const allowed: readonly AdminRole[] = MODULE_ROLES[module];
  if (!role || !allowed.includes(role)) return { ok: false, status: 403, code: 'forbidden' };
  return { ok: true, admin: { userId: session.userId, role, aal: 'aal2' } };
}
