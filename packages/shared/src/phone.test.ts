import { describe, expect, it } from 'vitest';
import { normalizeCameroonMobile, phoneIdentity, toByteaHex } from './phone.ts';

describe('normalizeCameroonMobile (decision M3: Cameroon only, E.164)', () => {
  it.each([
    ['677123456', '+237677123456'],
    ['6 77 12 34 56', '+237677123456'],
    ['677-12-34-56', '+237677123456'],
    ['+237 677 12 34 56', '+237677123456'],
    ['00237677123456', '+237677123456'],
    ['237677123456', '+237677123456'],
    ['  699 99 99 99 ', '+237699999999'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeCameroonMobile(input)).toBe(expected);
  });

  it.each([
    '',
    '77123456',
    '6771234567',
    '277123456', // fixed line, not a mobile
    '+2250707070707', // Côte d'Ivoire
    '+33612345678',
    'abc',
    '677123456; drop table',
  ])('rejects %j', (input) => {
    expect(normalizeCameroonMobile(input)).toBeNull();
  });
});

describe('phoneIdentity (ADR-04: HMAC-SHA256 with a secret pepper)', () => {
  const pepper = 'p'.repeat(48);

  it('is a 32-byte HMAC, stable for the same number and pepper', async () => {
    const a = await phoneIdentity('+237677123456', pepper);
    const b = await phoneIdentity('+237677123456', pepper);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(b);
  });

  it('differs with another pepper (a plain sha256 would be reversible, §3)', async () => {
    expect(await phoneIdentity('+237677123456', pepper)).not.toBe(
      await phoneIdentity('+237677123456', 'q'.repeat(48)),
    );
  });

  it('never contains the number itself', async () => {
    expect(await phoneIdentity('+237677123456', pepper)).not.toContain('677123456');
  });

  it('formats a bytea literal for PostgREST', () => {
    expect(toByteaHex('ab'.repeat(32))).toBe(`\\x${'ab'.repeat(32)}`);
  });
});
