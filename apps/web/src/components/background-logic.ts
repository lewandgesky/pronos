/**
 * Rotating background pictures (Q-54): pure logic, used by background-rotator.tsx. A random picture
 * every 5 minutes, never the same twice in a row; the choice survives a page change.
 */
export const BACKGROUND_COUNT = 8;
export const BACKGROUND_INTERVAL_MS = 5 * 60_000;
export const BACKGROUND_KEY = 'background';

export interface BackgroundState {
  /** 1-based number of the picture: /backgrounds/bg-<n>.webp */
  picture: number;
  /** When it was first shown (ms). */
  since: number;
}

export function parseBackground(raw: string | null): BackgroundState | null {
  const match = /^(\d+):(\d+)$/.exec(raw ?? '');
  if (!match) return null;
  const picture = Number(match[1]);
  return picture >= 1 && picture <= BACKGROUND_COUNT ? { picture, since: Number(match[2]) } : null;
}

/** Keeps the current picture until its 5 minutes are over, then draws another one. */
export function nextBackground(
  current: BackgroundState | null,
  now: number,
  random: () => number = Math.random,
): BackgroundState {
  if (current && now >= current.since && now - current.since < BACKGROUND_INTERVAL_MS) {
    return current;
  }
  const others = Array.from({ length: BACKGROUND_COUNT }, (_, i) => i + 1).filter(
    (n) => n !== current?.picture,
  );
  const picture = others[Math.floor(random() * others.length)] ?? 1;
  return { picture, since: now };
}
