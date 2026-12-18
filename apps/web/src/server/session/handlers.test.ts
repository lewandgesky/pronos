import { apiErrorSchema, meOutputSchema, recoverStartOutputSchema } from '@pronostics/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  handleMe,
  handleRecoverStart,
  handleRecoverVerify,
  handleRevokeDevice,
  type RecoveryDeps,
} from './handlers.ts';

const SID = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const CHALLENGE = '00000000-0000-4000-8000-0000000000c3';
const ok = {
  hasVipAccess: true,
  status: 'ok' as const,
  sessionId: SID,
  expiresAt: '2026-12-01T00:00:00.000Z',
};

describe('GET /api/me (§8.1)', () => {
  const devices = [
    {
      id: SID,
      label: 'Android',
      createdAt: '2026-11-20T10:00:00.000Z',
      lastSeenAt: '2026-11-20T10:00:00.000Z',
      current: true,
    },
  ];
  const deps = {
    listDevices: vi.fn(() => Promise.resolve(devices)),
    currentPlan: vi.fn(() => Promise.resolve('weekly' as const)),
  };

  it('returns expiry, plan and devices for an active session', async () => {
    const res = await handleMe(deps, ok);
    expect(res.status).toBe(200);
    expect(meOutputSchema.parse(res.body)).toEqual({
      expiresAt: '2026-12-01T00:00:00.000Z',
      active: true,
      plan: 'weekly',
      devices,
    });
  });

  it('still answers for an expired subscriber (to show the renewal), with active=false', async () => {
    const res = await handleMe(deps, { ...ok, hasVipAccess: false, status: 'expired' });
    expect(meOutputSchema.parse(res.body).active).toBe(false);
  });

  it.each([
    [{ hasVipAccess: false, status: 'anonymous' as const }, 401],
    [{ hasVipAccess: false, status: 'invalid' as const }, 401],
    [{ hasVipAccess: false, status: 'revoked' as const, sessionId: SID }, 401],
    [{ hasVipAccess: false, status: 'banned' as const, sessionId: SID }, 403],
  ])('refuses %j with %i', async (viewer, status) => {
    expect((await handleMe(deps, viewer)).status).toBe(status);
  });
});

describe('POST /api/me/devices/{id}/revoke', () => {
  it('revokes one of the own devices (204)', async () => {
    const revoke = vi.fn(() => Promise.resolve(true));
    const res = await handleRevokeDevice({ revoke }, ok, OTHER);
    expect(res).toEqual({ status: 204, body: null, clearCookie: false });
    expect(revoke).toHaveBeenCalledWith(SID, OTHER);
  });

  it('clears the cookie when the current device is revoked', async () => {
    const res = await handleRevokeDevice({ revoke: () => Promise.resolve(true) }, ok, SID);
    expect(res.clearCookie).toBe(true);
  });

  it('404 for a device that is not one of the own devices (no information leak)', async () => {
    expect(
      (await handleRevokeDevice({ revoke: () => Promise.resolve(false) }, ok, OTHER)).status,
    ).toBe(404);
  });

  it('401 without a session, 400 for a malformed id', async () => {
    expect(
      (
        await handleRevokeDevice(
          { revoke: () => Promise.resolve(true) },
          { hasVipAccess: false, status: 'anonymous' },
          OTHER,
        )
      ).status,
    ).toBe(401);
    expect(
      (await handleRevokeDevice({ revoke: () => Promise.resolve(true) }, ok, 'nope')).status,
    ).toBe(400);
  });
});

function recoveryDeps(overrides: Partial<RecoveryDeps> = {}) {
  const keys: string[] = [];
  const rateLimit = vi.fn((key: string, _limit: number, _window: number) => {
    keys.push(key);
    return Promise.resolve(true);
  });
  const sendCode = vi.fn((_input: { phone: string; code: string; challengeId: string }) =>
    Promise.resolve(),
  );
  const startChallenge = vi.fn((_hash: string, _codeHash: string) => Promise.resolve(CHALLENGE));
  const verify = vi.fn((_id: string, _codeHash: string, _label: string) =>
    Promise.resolve({ result: 'created' as const, sessionId: SID }),
  );
  const deferred: Promise<void>[] = [];
  const d: RecoveryDeps = {
    pepper: 'p'.repeat(48),
    defer: (task) => {
      deferred.push(task());
    },
    rateLimit,
    hasSubscription: () => Promise.resolve(true),
    startChallenge,
    verify,
    proof: { sendCode },
    randomCode: () => '123456',
    ...overrides,
  };
  const settle = () => Promise.all(deferred);
  return { d, keys, rateLimit, sendCode, startChallenge, verify, settle };
}

describe('POST /api/recover/start (O-05: proof of possession of the number)', () => {
  it('creates a challenge and sends the code to a subscriber', async () => {
    const { d, sendCode, startChallenge } = recoveryDeps();
    const res = await handleRecoverStart(d, { phone: '677123456' }, '198.51.100.7');
    expect(recoverStartOutputSchema.parse(res.body)).toEqual({ challengeId: CHALLENGE });
    expect(sendCode).toHaveBeenCalledWith({
      phone: '+237677123456',
      code: '123456',
      challengeId: CHALLENGE,
    });
    const [, codeHash] = startChallenge.mock.calls[0] ?? [];
    expect(codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(codeHash).not.toContain('123456');
  });

  it('answers exactly the same for an unknown number, without sending anything (no enumeration)', async () => {
    const { d, sendCode } = recoveryDeps({ hasSubscription: () => Promise.resolve(false) });
    const res = await handleRecoverStart(d, { phone: '677123456' }, '198.51.100.7');
    expect(res.status).toBe(200);
    expect(recoverStartOutputSchema.parse(res.body)).toEqual({ challengeId: CHALLENGE });
    expect(sendCode).not.toHaveBeenCalled();
  });

  it('answers the same when the code channel fails (no enumeration), logging without the number', async () => {
    const log = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const { d, settle } = recoveryDeps({
      proof: { sendCode: () => Promise.reject(new Error('whatsapp send failed (500)')) },
    });
    const res = await handleRecoverStart(d, { phone: '677123456' }, '198.51.100.7');
    await settle();
    expect(res.status).toBe(200);
    expect(recoverStartOutputSchema.parse(res.body)).toEqual({ challengeId: CHALLENGE });
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/677123456|123456/);
    log.mockRestore();
  });

  it('answers without waiting for the code to be sent (no timing enumeration, M8)', async () => {
    const { d } = recoveryDeps({
      proof: { sendCode: () => new Promise<void>(() => undefined) }, // never settles
    });
    const res = await handleRecoverStart(d, { phone: '677123456' }, '198.51.100.7');
    expect(res.status).toBe(200);
  });

  it('limits to 3 per hour per number, keyed by hash only (INV-03)', async () => {
    const { d, rateLimit, keys } = recoveryDeps();
    await handleRecoverStart(d, { phone: '677123456' }, '198.51.100.7');
    expect(rateLimit).toHaveBeenCalledWith(
      expect.stringMatching(/^recover:phone:[0-9a-f]{64}$/),
      3,
      3600,
    );
    expect(keys.join(' ')).not.toContain('677123456');
  });

  it('T-14 (recovery): 429 over the limit, 503 without a proof channel', async () => {
    expect(
      (
        await handleRecoverStart(
          recoveryDeps({ rateLimit: () => Promise.resolve(false) }).d,
          { phone: '677123456' },
          null,
        )
      ).status,
    ).toBe(429);
    expect(
      (await handleRecoverStart(recoveryDeps({ proof: null }).d, { phone: '677123456' }, null))
        .status,
    ).toBe(503);
  });

  it('rejects a non-Cameroon number', async () => {
    const res = await handleRecoverStart(recoveryDeps().d, { phone: '+2250707070707' }, null);
    expect(apiErrorSchema.parse(res.body).error.code).toBe('invalid_phone');
  });
});

describe('POST /api/recover/verify', () => {
  it('opens a session for the right code', async () => {
    const { d, verify } = recoveryDeps();
    const res = await handleRecoverVerify(
      d,
      { challengeId: CHALLENGE, code: '123456' },
      '198.51.100.7',
      'Android',
    );
    expect(res).toEqual({ status: 200, body: { ok: true }, sessionId: SID });
    expect(verify).toHaveBeenCalledWith(
      CHALLENGE,
      expect.stringMatching(/^[0-9a-f]{64}$/),
      'Android',
    );
  });

  it('refuses a wrong code without saying why', async () => {
    const { d } = recoveryDeps({
      verify: () => Promise.resolve({ result: 'invalid' as const, sessionId: null }),
    });
    const res = await handleRecoverVerify(d, { challengeId: CHALLENGE, code: '000000' }, null, 'x');
    expect(res.status).toBe(400);
    expect(apiErrorSchema.parse(res.body).error.code).toBe('invalid_code');
  });

  it('limits to 5 per hour (IP and challenge)', async () => {
    const { d, rateLimit } = recoveryDeps();
    await handleRecoverVerify(d, { challengeId: CHALLENGE, code: '123456' }, '198.51.100.7', 'x');
    expect(rateLimit).toHaveBeenCalledWith('recover:verify:ip:198.51.100.7', 5, 3600);
    expect(rateLimit).toHaveBeenCalledWith(`recover:verify:challenge:${CHALLENGE}`, 5, 3600);
  });
});
