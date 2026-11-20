import { describe, expect, it } from 'vitest';
import { parseBulk } from './bulk.ts';

describe('parseBulk (bulk entry, one single-match tip per line)', () => {
  it('parses valid lines, in Douala time, with comma or dot decimals', () => {
    const { tips, errors } = parseBulk(
      [
        'football-tips; Ligue 1; Canon; Coton Sport; 2026-11-21 18:00; 1x2; 1; 1,85',
        '',
        '# a comment is ignored',
        'basketball-tips;Elite;Eagles;Lions;2026-11-22 20:30;handicap;Eagles -4.5;1.9',
      ].join('\n'),
    );
    expect(errors).toEqual([]);
    expect(tips).toHaveLength(2);
    expect(tips[0]).toEqual({
      section: 'football-tips',
      confidence: null,
      analysis: null,
      legs: [
        {
          sport: 'football',
          competition: 'Ligue 1',
          home: 'Canon',
          away: 'Coton Sport',
          kickoffAt: '2026-11-21T17:00:00.000Z',
          market: '1x2',
          pick: '1',
          odds: 1.85,
        },
      ],
    });
    expect(tips[1]?.legs[0]?.sport).toBe('basketball');
  });

  it('reports each bad line with its number and the reason', () => {
    const { tips, errors } = parseBulk(
      [
        'football-tips;L;A;B;2026-11-21 18:00;1x2;1',
        'football-tips;L;A;B;21/11 18h;1x2;1;1.5',
        'football-tips;L;A;B;2026-11-21 18:00;corners;1;1.5',
        'football-tips;L;A;B;2026-11-21 18:00;1x2;1;0.9',
      ].join('\n'),
    );
    expect(tips).toEqual([]);
    expect(errors).toEqual([
      { line: 1, code: 'bulk.columns' },
      { line: 2, code: 'bulk.date' },
      { line: 3, code: 'bulk.market' },
      { line: 4, code: 'bulk.odds' },
    ]);
  });

  it('refuses more than 50 tips (same limit as the API)', () => {
    const line = 'football-tips;L;A;B;2026-11-21 18:00;1x2;1;1.5';
    const { errors } = parseBulk(Array.from({ length: 51 }, () => line).join('\n'));
    expect(errors).toEqual([{ line: 51, code: 'bulk.tooMany' }]);
  });
});
