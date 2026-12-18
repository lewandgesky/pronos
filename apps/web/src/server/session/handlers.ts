import {
  apiError,
  meOutputSchema,
  normalizeCameroonMobile,
  okSchema,
  phoneIdentity,
  recoverStartInputSchema,
  recoverStartOutputSchema,
  recoverVerifyInputSchema,
  type DeviceDto,
  type PlanCode,
} from '@pronostics/shared';
import { z } from 'zod';
import type { Viewer } from './access.ts';

/**
 * Session routes (§8.1, M4), framework-free. Phone numbers are only normalized and hashed
 * (INV-03); recovery codes are only stored as HMAC (pepper) in the database.
 */
export interface Result {
  status: number;
  body: unknown;
}

function fail(status: number, code: string): Result {
  return { status, body: apiError(code, 'Request failed') };
}

function sessionRefusal(viewer: Viewer): Result | null {
  if (!viewer.sessionId || viewer.status === 'invalid' || viewer.status === 'anonymous') {
    return fail(401, 'unauthenticated');
  }
  if (viewer.status === 'banned') return fail(403, 'banned');
  if (viewer.status === 'revoked' || viewer.status === 'unknown')
    return fail(401, 'session_invalid');
  return null;
}

// GET /api/me ---------------------------------------------------------------------------------------
export interface MeDeps {
  listDevices(sessionId: string): Promise<DeviceDto[]>;
  currentPlan(sessionId: string): Promise<PlanCode | null>;
}

export async function handleMe(deps: MeDeps, viewer: Viewer): Promise<Result> {
  const refused = sessionRefusal(viewer);
  if (refused || !viewer.sessionId) return refused ?? fail(401, 'unauthenticated');
  const [devices, plan] = await Promise.all([
    deps.listDevices(viewer.sessionId),
    deps.currentPlan(viewer.sessionId),
  ]);
  return {
    status: 200,
    body: meOutputSchema.parse({
      expiresAt: viewer.expiresAt ?? null,
      active: viewer.status === 'ok',
      plan,
      devices,
    }),
  };
}

// POST /api/me/devices/{id}/revoke -------------------------------------------------------------------
const uuid = z.uuid();

export async function handleRevokeDevice(
  deps: { revoke(sessionId: string, deviceId: string): Promise<boolean> },
  viewer: Viewer,
  deviceId: string,
): Promise<Result & { clearCookie: boolean }> {
  const refused = sessionRefusal(viewer);
  if (refused || !viewer.sessionId)
    return { ...(refused ?? fail(401, 'unauthenticated')), clearCookie: false };
  if (!uuid.safeParse(deviceId).success)
    return { ...fail(400, 'invalid_request'), clearCookie: false };
  const revoked = await deps.revoke(viewer.sessionId, deviceId);
  if (!revoked) return { ...fail(404, 'not_found'), clearCookie: false };
  return { status: 204, body: null, clearCookie: deviceId === viewer.sessionId };
}

// Account recovery (O-05) ------------------------------------------------------------------------------
/** Sends the one-time code. Real channel (SMS or WhatsApp) still to choose: see OPEN_QUESTIONS. */
export interface ProofProvider {
  sendCode(input: { phone: string; code: string; challengeId: string }): Promise<void>;
}

export interface RecoveryDeps {
  pepper: string;
  rateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean>;
  hasSubscription(phoneHashHex: string): Promise<boolean>;
  startChallenge(phoneHashHex: string, codeHashHex: string): Promise<string>;
  verify(
    challengeId: string,
    codeHashHex: string,
    label: string,
  ): Promise<{ result: 'created' | 'invalid'; sessionId: string | null }>;
  /** null when no proof channel is configured: recovery is then unavailable (503). */
  proof: ProofProvider | null;
  randomCode(): string;
  /**
   * Runs work after the response is sent (Next.js `after`). The code is sent this way so that a
   * subscriber's answer does not take longer than an unknown number's (no timing enumeration).
   */
  defer(task: () => Promise<void>): void;
}

const HOUR = 3600;

/** HMAC(pepper, "recovery:" + code): the code itself is never stored. */
function codeHash(pepper: string, code: string): Promise<string> {
  return phoneIdentity(`recovery:${code}`, pepper);
}

export async function handleRecoverStart(
  deps: RecoveryDeps,
  raw: unknown,
  ip: string | null,
): Promise<Result> {
  const input = recoverStartInputSchema.safeParse(raw);
  if (!input.success) return fail(400, 'invalid_request');
  const phone = normalizeCameroonMobile(input.data.phone);
  if (!phone) return fail(400, 'invalid_phone');
  if (!deps.proof) return fail(503, 'recovery_unavailable');

  const phoneHash = await phoneIdentity(phone, deps.pepper);
  if (!(await deps.rateLimit(`recover:ip:${ip ?? 'unknown'}`, 10, HOUR)))
    return fail(429, 'rate_limited');
  if (!(await deps.rateLimit(`recover:phone:${phoneHash}`, 3, HOUR)))
    return fail(429, 'rate_limited');

  const code = deps.randomCode();
  const challengeId = await deps.startChallenge(phoneHash, await codeHash(deps.pepper, code));
  // Same answer, and same timing, whether or not the number is a subscriber: only subscribers
  // receive a code, sent after the response.
  if (await deps.hasSubscription(phoneHash)) {
    const proof = deps.proof;
    deps.defer(async () => {
      try {
        await proof.sendCode({ phone, code, challengeId });
      } catch (error) {
        // A failure must not change the answer (it would reveal a subscriber). Log without the number.
        const reason = error instanceof Error ? error.message : 'unknown error';
        process.stderr.write(`[recovery] code not sent for challenge ${challengeId}: ${reason}\n`);
      }
    });
  }
  return { status: 200, body: recoverStartOutputSchema.parse({ challengeId }) };
}

export async function handleRecoverVerify(
  deps: RecoveryDeps,
  raw: unknown,
  ip: string | null,
  label: string,
): Promise<Result & { sessionId?: string }> {
  const input = recoverVerifyInputSchema.safeParse(raw);
  if (!input.success) return fail(400, 'invalid_request');
  if (!(await deps.rateLimit(`recover:verify:ip:${ip ?? 'unknown'}`, 5, HOUR)))
    return fail(429, 'rate_limited');
  if (!(await deps.rateLimit(`recover:verify:challenge:${input.data.challengeId}`, 5, HOUR))) {
    return fail(429, 'rate_limited');
  }
  const outcome = await deps.verify(
    input.data.challengeId,
    await codeHash(deps.pepper, input.data.code),
    label,
  );
  if (outcome.result !== 'created' || !outcome.sessionId) return fail(400, 'invalid_code');
  return { status: 200, body: okSchema.parse({ ok: true }), sessionId: outcome.sessionId };
}

/** Six random digits from a CSPRNG, without modulo bias (rejection sampling). */
export function randomSixDigits(): string {
  const limit = 4_294_000_000; // largest multiple of 1 000 000 below 2^32
  for (;;) {
    const value = crypto.getRandomValues(new Uint32Array(1))[0] ?? limit;
    if (value < limit) return String(value % 1_000_000).padStart(6, '0');
  }
}

/** Short device label from the User-Agent (the full UA is never stored). */
export function deviceLabel(userAgent: string | null): string {
  const ua = userAgent ?? '';
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iPhone';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Macintosh|Mac OS/i.test(ua)) return 'Mac';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Web';
}
