import { describe, expect, it } from 'vitest';
import {
  doualaDayKey,
  formatKickoffTime,
  groupTipsByDay,
  parseTipView,
  splitScore,
} from './tip-days.ts';

// 2026-11-27 10:00 in Douala (UTC+1).
const NOW = Date.parse('2026-11-27T09:00:00Z');
const tip = (id: string, ...kickoffs: string[]) => ({
  id,
  legs: kickoffs.map((kickoffAt) => ({ kickoffAt })),
});

describe('match days in Africa/Douala (ADR-07)', () => {
  it('23:30 UTC is already the next day in Douala', () => {
    expect(doualaDayKey('2026-11-26T23:30:00Z')).toBe('2026-11-27');
    expect(formatKickoffTime('2026-11-26T23:30:00Z')).toBe('00:30');
  });
});

describe('groupTipsByDay (Today tips / Old tips)', () => {
  const tips = [
    tip('today-late', '2026-11-27T21:00:00Z'),
    tip('today-early', '2026-11-27T14:00:00Z'),
    tip('tomorrow', '2026-11-28T15:00:00Z'),
    tip('yesterday', '2026-11-26T19:00:00Z'),
    tip('last-week', '2026-11-20T19:00:00Z'),
    // An accumulator belongs to the day of its first match.
    tip('acca', '2026-11-26T22:30:00Z', '2026-11-27T18:00:00Z'),
  ];

  it('today view: today then the next days, earliest kickoff first', () => {
    expect(
      groupTipsByDay(tips, 'today', NOW).map((d) => [d.label, d.tips.map((t) => t.id)]),
    ).toEqual([
      ['27.11.2026', ['today-early', 'today-late']],
      ['28.11.2026', ['tomorrow']],
    ]);
  });

  it('old view: past days, most recent first', () => {
    expect(groupTipsByDay(tips, 'old', NOW).map((d) => [d.label, d.tips.map((t) => t.id)])).toEqual(
      [
        ['26.11.2026', ['yesterday', 'acca']],
        ['20.11.2026', ['last-week']],
      ],
    );
  });

  it('skips a ticket without matches', () => {
    expect(groupTipsByDay([tip('empty')], 'today', NOW)).toEqual([]);
  });
});

describe('helpers', () => {
  it('parseTipView defaults to today', () => {
    expect(parseTipView('old')).toBe('old');
    expect(parseTipView(undefined)).toBe('today');
    expect(parseTipView('x')).toBe('today');
  });

  it('splitScore', () => {
    expect(splitScore('2-1')).toEqual(['2', '1']);
    expect(splitScore('102-98')).toEqual(['102', '98']);
    expect(splitScore(null)).toEqual(['-', '-']);
  });
});
