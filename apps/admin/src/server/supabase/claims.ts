import { z } from 'zod';
import type { AdminSession } from '../ports.ts';

/**
 * Turns verified Supabase JWT claims into an AdminSession. `aal` says whether MFA was completed;
 * `amr` lists the authentication methods with their time, so the oldest one is when the session
 * began (8-hour limit, §10). Anything unexpected means "no session".
 */
const claimsSchema = z.object({
  sub: z.uuid(),
  aal: z.enum(['aal1', 'aal2']),
  amr: z.array(z.object({ method: z.string(), timestamp: z.number() })).min(1),
});

export function sessionFromClaims(
  claims: unknown,
  lastActivityAt: number | null,
): AdminSession | null {
  const parsed = claimsSchema.safeParse(claims);
  if (!parsed.success) return null;
  const first = Math.min(...parsed.data.amr.map((entry) => entry.timestamp));
  return {
    userId: parsed.data.sub,
    aal: parsed.data.aal,
    authenticatedAt: first * 1000,
    lastActivityAt,
  };
}

/** Activity cookie (§10, 30-minute inactivity sign-out), set by the proxy on each request. */
export const ACTIVITY_COOKIE = 'adm_last';

export function parseActivity(value: string | undefined): number | null {
  if (!value || !/^\d{10,16}$/.test(value)) return null;
  return Number(value);
}
