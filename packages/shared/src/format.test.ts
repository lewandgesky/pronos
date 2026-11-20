import { describe, expect, it } from 'vitest';
import {
  doualaInputToIso,
  formatKickoff,
  formatOdds,
  formatXaf,
  isoToDoualaInput,
  totalOdds,
} from './format.ts';

const NBSP = ' ';

describe('formatXaf (§11: amounts as "2 000 FCFA")', () => {
  it.each([
    [600, `600${NBSP}FCFA`],
    [2000, `2${NBSP}000${NBSP}FCFA`],
    [1250000, `1${NBSP}250${NBSP}000${NBSP}FCFA`],
    [0, `0${NBSP}FCFA`],
  ])('formats %i as %s', (amount, expected) => {
    expect(formatXaf(amount)).toBe(expected);
  });

  it('uses the same grouping in English', () => {
    expect(formatXaf(2000, 'en')).toBe(`2${NBSP}000${NBSP}FCFA`);
  });

  it('refuses non-integer amounts (INV-10)', () => {
    expect(() => formatXaf(599.5)).toThrow();
  });
});

describe('formatKickoff (T-17, ADR-07: display in Africa/Douala)', () => {
  it('shows a UTC instant in Douala time (UTC+1)', () => {
    // 18:00 UTC = 19:00 in Douala.
    expect(formatKickoff('2026-11-19T18:00:00Z', 'fr')).toBe('jeu. 19 nov., 19:00');
  });

  it('crosses midnight in Douala time, not in UTC', () => {
    // 23:30 UTC on the 19th = 00:30 on the 20th in Douala.
    expect(formatKickoff('2026-11-19T23:30:00Z', 'fr')).toBe('ven. 20 nov., 00:30');
  });

  it('formats in English with a 24-hour clock', () => {
    expect(formatKickoff('2026-11-19T18:00:00Z', 'en')).toBe('Thu 19 Nov, 19:00');
  });

  it('does not depend on the host time zone', () => {
    const previous = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';
    try {
      expect(formatKickoff('2026-11-19T18:00:00Z', 'fr')).toBe('jeu. 19 nov., 19:00');
    } finally {
      process.env.TZ = previous;
    }
  });
});

describe('totalOdds and formatOdds', () => {
  it('multiplies the legs of an accumulator', () => {
    expect(totalOdds([1.5, 2, 1.85])).toBeCloseTo(5.55, 6);
  });

  it('is 1 leg = its own odds', () => {
    expect(totalOdds([1.85])).toBe(1.85);
  });

  it('formats odds with two decimals', () => {
    expect(formatOdds(5.55, 'fr')).toBe('5,55');
    expect(formatOdds(2, 'en')).toBe('2.00');
  });
});

describe('Douala date inputs (ADR-07, admin forms)', () => {
  it('reads a datetime-local value as Douala time', () => {
    expect(doualaInputToIso('2026-11-21T18:00')).toBe('2026-11-21T17:00:00.000Z');
  });

  it('round-trips through the input format', () => {
    expect(isoToDoualaInput('2026-11-21T17:00:00.000Z')).toBe('2026-11-21T18:00');
    expect(isoToDoualaInput('2026-11-21T23:30:00Z')).toBe('2026-11-22T00:30');
  });

  it.each(['', '2026-11-21', '21/11/2026 18:00', '2026-13-40T99:99'])('rejects %j', (value) => {
    expect(doualaInputToIso(value)).toBeNull();
  });
});
