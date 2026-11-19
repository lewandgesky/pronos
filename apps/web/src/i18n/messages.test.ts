import { describe, expect, it } from 'vitest';
import en from '../../messages/en.json' with { type: 'json' };
import fr from '../../messages/fr.json' with { type: 'json' };
import { pickLocale, translator } from './messages.ts';

describe('messages (ADR-10)', () => {
  it('French and English have exactly the same keys', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(fr).sort());
  });

  it('no message is empty', () => {
    for (const [key, value] of [...Object.entries(fr), ...Object.entries(en)]) {
      expect(value.trim(), key).not.toBe('');
    }
  });

  it('placeholders are the same in both languages', () => {
    const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of Object.keys(fr) as (keyof typeof fr)[]) {
      expect(placeholders(en[key]), key).toEqual(placeholders(fr[key]));
    }
  });

  it('interpolates variables', () => {
    expect(translator('fr')('tips.confidence', { value: 4 })).toBe('Confiance : 4/5');
    expect(translator('en')('tips.match', { home: 'A', away: 'B' })).toBe('A – B');
  });

  it('uses the provisional app title from O-06', () => {
    expect(translator('fr')('app.title')).toBe('Favorite Tips');
  });
});

describe('pickLocale (§11: browser detection, French by default)', () => {
  it.each([
    [undefined, 'fr'],
    ['', 'fr'],
    ['en-US,en;q=0.9', 'en'],
    ['fr-CM,fr;q=0.9,en;q=0.8', 'fr'],
    ['de-DE,de;q=0.9,en;q=0.5', 'en'],
    ['de-DE', 'fr'],
    ['en;q=0.2,fr;q=0.8', 'fr'],
  ])('%s -> %s', (header, expected) => {
    expect(pickLocale(header)).toBe(expected);
  });
});
