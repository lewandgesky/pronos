import { describe, expect, it } from 'vitest';
import { MAX_SKEW_SECONDS, ReplayGuard, signRequest, verifyRequest } from './relay-signature.ts';

const SECRET = 's'.repeat(48);
const BODY = JSON.stringify({ orderId: 'a', amountXaf: 600 });
const NOW = 1_800_000_000;

describe('relay <-> Edge Function signature (§9)', () => {
  it('accepts a correctly signed, fresh request', async () => {
    const headers = await signRequest(SECRET, BODY, NOW);
    expect(await verifyRequest(SECRET, BODY, headers, NOW + 10)).toEqual({ ok: true });
  });

  it('signs timestamp + "." + body with HMAC-SHA256 (hex)', async () => {
    const headers = await signRequest(SECRET, BODY, NOW);
    expect(headers['x-timestamp']).toBe(String(NOW));
    expect(headers['x-signature']).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejects a modified body', async () => {
    const headers = await signRequest(SECRET, BODY, NOW);
    const tampered = BODY.replace('600', '60');
    expect(await verifyRequest(SECRET, tampered, headers, NOW)).toEqual({
      ok: false,
      reason: 'bad_signature',
    });
  });

  it('rejects another secret', async () => {
    const headers = await signRequest('x'.repeat(48), BODY, NOW);
    expect((await verifyRequest(SECRET, BODY, headers, NOW)).ok).toBe(false);
  });

  it('rejects a timestamp older than 5 minutes (stale replay)', async () => {
    const headers = await signRequest(SECRET, BODY, NOW);
    expect(await verifyRequest(SECRET, BODY, headers, NOW + MAX_SKEW_SECONDS + 1)).toEqual({
      ok: false,
      reason: 'stale',
    });
  });

  it('rejects a timestamp too far in the future', async () => {
    const headers = await signRequest(SECRET, BODY, NOW + MAX_SKEW_SECONDS + 1);
    expect((await verifyRequest(SECRET, BODY, headers, NOW)).ok).toBe(false);
  });

  it.each([
    [{}],
    [{ 'x-timestamp': 'abc', 'x-signature': 'f'.repeat(64) }],
    [{ 'x-timestamp': String(NOW), 'x-signature': 'not-hex' }],
  ])('rejects missing or malformed headers %j', async (headers) => {
    expect((await verifyRequest(SECRET, BODY, headers, NOW)).ok).toBe(false);
  });
});

describe('ReplayGuard (a valid signed request is accepted once)', () => {
  it('refuses the same signature twice within the window', () => {
    const guard = new ReplayGuard();
    expect(guard.firstSeen('sig-1', NOW)).toBe(true);
    expect(guard.firstSeen('sig-1', NOW + 30)).toBe(false);
    expect(guard.firstSeen('sig-2', NOW + 30)).toBe(true);
  });

  it('forgets signatures once they are too old to be accepted anyway', () => {
    const guard = new ReplayGuard();
    guard.firstSeen('sig-1', NOW);
    expect(guard.size(NOW + MAX_SKEW_SECONDS * 2 + 1)).toBe(0);
  });
});
