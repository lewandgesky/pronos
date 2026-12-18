import { after } from 'next/server';
import { deviceDtoSchema, planCodeSchema, toByteaHex } from '@pronostics/shared';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { getServiceDb, rpc } from '../db.ts';
import { getWebEnv } from '../env.ts';
import { ANONYMOUS_VIEWER, resolveViewer, type SessionStore, type Viewer } from './access.ts';
import type { MeDeps, ProofProvider, RecoveryDeps } from './handlers.ts';
import { randomSixDigits } from './handlers.ts';
import { SESSION_TTL_SECONDS, signSession } from './jwt.ts';
import { watermarkFor } from './watermark.ts';
import { createWhatsAppProof } from './whatsapp.ts';

/**
 * Next.js side of the device session (ADR-08, §7.6): the `__Host-` cookie (httpOnly, Secure,
 * SameSite=Lax, path /, no domain), viewer resolution against the database (INV-15), and the
 * real adapters of the session routes. Server only.
 */
export const SESSION_COOKIE = '__Host-session';
/** Re-issue the cookie once a day of use, so the 90-day expiry slides. */
const SLIDE_AFTER_SECONDS = 24 * 60 * 60;

function signingKeys() {
  const env = getWebEnv();
  if (!env.JWT_SIGNING_SECRET || !env.WATERMARK_SECRET) return null;
  const keys: Record<string, string> = { [env.JWT_SIGNING_KID]: env.JWT_SIGNING_SECRET };
  if (env.JWT_PREVIOUS_SECRET && env.JWT_PREVIOUS_KID)
    keys[env.JWT_PREVIOUS_KID] = env.JWT_PREVIOUS_SECRET;
  return {
    current: { kid: env.JWT_SIGNING_KID, secret: env.JWT_SIGNING_SECRET },
    keys,
    watermarkSecret: env.WATERMARK_SECRET,
  };
}

const accessSchema = z.array(
  z.object({
    status: z.enum(['ok', 'revoked', 'banned', 'expired', 'unknown']),
    expires_at: z.string().nullable(),
  }),
);

const sessionStore: SessionStore = {
  access: async (sessionId) => {
    const db = getServiceDb();
    if (!db) return { status: 'unknown', expiresAt: null };
    const [row] = accessSchema.parse(await rpc(db, 'fn_session_access', { p_session: sessionId }));
    return {
      status: row?.status ?? 'unknown',
      expiresAt: row?.expires_at ? new Date(row.expires_at).toISOString() : null,
    };
  },
};

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** The current reader, checked in the database on every call (never trust the JWT alone). */
export async function getViewer(): Promise<Viewer> {
  const keys = signingKeys();
  if (!keys || !getServiceDb()) return ANONYMOUS_VIEWER;
  const cookie = (await cookies()).get(SESSION_COOKIE)?.value;
  return resolveViewer(cookie, { keys: keys.keys, store: sessionStore, now: nowSeconds() });
}

/** Sets the session cookie (route handlers and server actions only). */
export async function setSessionCookie(sessionId: string): Promise<void> {
  const keys = signingKeys();
  if (!keys) throw new Error('Session keys missing');
  const wm = await watermarkFor(sessionId, keys.watermarkSecret);
  const token = await signSession({ sid: sessionId, wm }, keys.current, nowSeconds());
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete({
    name: SESSION_COOKIE,
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'lax',
  });
}

/** Sliding expiry: re-issue the cookie of an active session once per day of use. */
export async function slideSession(viewer: Viewer): Promise<void> {
  if (viewer.status === 'ok' && viewer.sessionId && viewer.issuedAt !== undefined) {
    if (nowSeconds() - viewer.issuedAt > SLIDE_AFTER_SECONDS)
      await setSessionCookie(viewer.sessionId);
  } else if (
    viewer.status === 'invalid' ||
    viewer.status === 'revoked' ||
    viewer.status === 'unknown'
  ) {
    await clearSessionCookie();
  }
}

// Route adapters ------------------------------------------------------------------------------------
const deviceRowsSchema = z.array(
  z.object({
    id: z.uuid(),
    label: z.string().nullable(),
    created_at: z.string(),
    last_seen_at: z.string(),
    is_current: z.boolean(),
  }),
);

export function getMeDeps():
  (MeDeps & { revoke(sessionId: string, deviceId: string): Promise<boolean> }) | null {
  const db = getServiceDb();
  if (!db) return null;
  return {
    listDevices: async (sessionId) =>
      deviceRowsSchema.parse(await rpc(db, 'fn_list_devices', { p_session: sessionId })).map((d) =>
        deviceDtoSchema.parse({
          id: d.id,
          label: d.label,
          createdAt: new Date(d.created_at).toISOString(),
          lastSeenAt: new Date(d.last_seen_at).toISOString(),
          current: d.is_current,
        }),
      ),
    currentPlan: async (sessionId) =>
      planCodeSchema.nullable().parse(await rpc(db, 'fn_current_plan', { p_session: sessionId })),
    revoke: async (sessionId, deviceId) =>
      z
        .boolean()
        .parse(await rpc(db, 'fn_revoke_device', { p_session: sessionId, p_device: deviceId })),
  };
}

/** O-05 dev channel: prints the code with its challenge id only (never the phone, INV-03). */
const devProof: ProofProvider = {
  sendCode: ({ code, challengeId }) => {
    process.stdout.write(`[dev recovery] challenge ${challengeId}: code ${code}\n`);
    return Promise.resolve();
  },
};

function recoveryProof(env: ReturnType<typeof getWebEnv>): ProofProvider | null {
  if (env.RECOVERY_PROOF === 'dev') return devProof;
  if (
    env.RECOVERY_PROOF === 'whatsapp' &&
    env.WHATSAPP_PHONE_NUMBER_ID &&
    env.WHATSAPP_ACCESS_TOKEN &&
    env.WHATSAPP_TEMPLATE_NAME
  ) {
    return createWhatsAppProof({
      phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
      accessToken: env.WHATSAPP_ACCESS_TOKEN,
      template: env.WHATSAPP_TEMPLATE_NAME,
      language: env.WHATSAPP_TEMPLATE_LANG,
      apiVersion: env.WHATSAPP_API_VERSION,
    });
  }
  return null;
}

const claimSchema = z.array(z.object({ result: z.string(), session_id: z.uuid().nullable() }));

export function getRecoveryDeps(): RecoveryDeps | null {
  const db = getServiceDb();
  const env = getWebEnv();
  if (!db || !env.PHONE_HMAC_PEPPER) return null;
  return {
    pepper: env.PHONE_HMAC_PEPPER,
    defer: (task) => {
      after(task);
    },
    rateLimit: async (key, limit, windowSeconds) =>
      z.boolean().parse(
        await rpc(db, 'rate_limit_hit', {
          p_key: key,
          p_limit: limit,
          p_window: `${String(windowSeconds)} seconds`,
        }),
      ),
    hasSubscription: async (hash) =>
      z.boolean().parse(await rpc(db, 'fn_has_subscription', { p_phone_hash: toByteaHex(hash) })),
    startChallenge: async (hash, codeHash) =>
      z.uuid().parse(
        await rpc(db, 'fn_recovery_start', {
          p_phone_hash: toByteaHex(hash),
          p_code_hash: toByteaHex(codeHash),
        }),
      ),
    verify: async (challengeId, codeHash, label) => {
      const [row] = claimSchema.parse(
        await rpc(db, 'fn_recovery_verify', {
          p_challenge: challengeId,
          p_code_hash: toByteaHex(codeHash),
          p_label: label,
        }),
      );
      return row?.result === 'created' && row.session_id
        ? { result: 'created', sessionId: row.session_id }
        : { result: 'invalid', sessionId: null };
    },
    // TODO(decision O-05): real SMS / WhatsApp provider still to choose (docs/OPEN_QUESTIONS.md).
    proof: recoveryProof(env),
    randomCode: randomSixDigits,
  };
}

export async function claimPaymentSession(orderId: string, label: string) {
  const db = getServiceDb();
  if (!db) return { result: 'unknown_order' as const, sessionId: null };
  const [row] = claimSchema.parse(
    await rpc(db, 'fn_claim_payment_session', { p_order: orderId, p_label: label }),
  );
  const result = z
    .enum(['created', 'already_claimed', 'not_confirmed', 'unknown_order'])
    .parse(row?.result);
  return { result, sessionId: row?.session_id ?? null };
}
