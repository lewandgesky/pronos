import { describe, expect, it } from 'vitest';
import {
  BACKGROUND_COUNT,
  BACKGROUND_INTERVAL_MS,
  nextBackground,
  parseBackground,
} from './background-logic.ts';

const NOW = 1_800_000_000_000;

describe('nextBackground', () => {
  it('keeps the picture for 5 minutes, then changes it', () => {
    const current = { picture: 3, since: NOW };
    expect(nextBackground(current, NOW + BACKGROUND_INTERVAL_MS - 1)).toBe(current);
    const next = nextBackground(current, NOW + BACKGROUND_INTERVAL_MS);
    expect(next.picture).not.toBe(3);
    expect(next.since).toBe(NOW + BACKGROUND_INTERVAL_MS);
  });

  it('can draw every picture, never the same twice in a row', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 100; i += 1) {
      const { picture } = nextBackground({ picture: 1, since: 0 }, NOW, () => i / 100);
      seen.add(picture);
    }
    expect([...seen].sort()).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(nextBackground(null, NOW, () => 0).picture).toBe(1);
    expect(nextBackground(null, NOW, () => 0.999).picture).toBe(BACKGROUND_COUNT);
  });

  it('draws again when the stored time is in the future (clock changed)', () => {
    expect(nextBackground({ picture: 2, since: NOW + 1 }, NOW).since).toBe(NOW);
  });
});

describe('parseBackground', () => {
  it('reads a stored value and ignores anything else', () => {
    expect(parseBackground(`4:${String(NOW)}`)).toEqual({ picture: 4, since: NOW });
    for (const raw of [null, '', '0:1', '9:1', 'x', '1', '1:x']) {
      expect(parseBackground(raw)).toBeNull();
    }
  });
});
