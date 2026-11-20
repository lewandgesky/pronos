import { describe, expect, it } from 'vitest';
import en from '../messages/tip.en.json' with { type: 'json' };
import fr from '../messages/tip.fr.json' with { type: 'json' };

describe('tip card messages (ADR-10)', () => {
  it('French and English have exactly the same keys', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(fr).sort());
  });

  it('cover every market, sport and result', () => {
    for (const key of [
      'market.1x2',
      'market.double_chance',
      'market.over_under',
      'market.btts',
      'market.correct_score',
      'market.htft',
      'market.handicap',
      'market.other',
      'sport.football',
      'sport.basketball',
      'result.pending',
      'result.won',
      'result.lost',
      'result.void',
    ]) {
      expect(fr, key).toHaveProperty([key]);
    }
  });
});
