import { describe, expect, it } from 'vitest';
import { parseActivity, sessionFromClaims } from './claims.ts';

const SUB = '00000000-0000-4000-a000-000000000001';

describe('sessionFromClaims', () => {
  it('reads aal and the first authentication time from amr', () => {
    const session = sessionFromClaims(
      {
        sub: SUB,
        aal: 'aal2',
        amr: [
          { method: 'totp', timestamp: 1_800_000_100 },
          { method: 'password', timestamp: 1_800_000_000 },
        ],
      },
      42,
    );
    expect(session).toEqual({
      userId: SUB,
      aal: 'aal2',
      authenticatedAt: 1_800_000_000_000,
      lastActivityAt: 42,
    });
  });

  it('keeps aal1 as aal1 (MFA not completed)', () => {
    expect(
      sessionFromClaims(
        { sub: SUB, aal: 'aal1', amr: [{ method: 'password', timestamp: 1 }] },
        null,
      )?.aal,
    ).toBe('aal1');
  });

  it.each([null, {}, { sub: 'x', aal: 'aal2', amr: [] }, { sub: SUB, aal: 'aal3', amr: [] }])(
    'treats unexpected claims as no session: %j',
    (claims) => {
      expect(sessionFromClaims(claims, null)).toBeNull();
    },
  );
});

describe('parseActivity', () => {
  it('accepts a millisecond timestamp and rejects anything else', () => {
    expect(parseActivity('1800000000000')).toBe(1_800_000_000_000);
    expect(parseActivity(undefined)).toBeNull();
    expect(parseActivity('yesterday')).toBeNull();
  });
});
