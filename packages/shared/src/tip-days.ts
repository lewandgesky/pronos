import { DISPLAY_TIME_ZONE } from './plans.ts';

/**
 * Section pages (reference capture "Today tips / Old tips"): tickets are grouped by match day in
 * Africa/Douala (ADR-07). A ticket's day is the day of its first kickoff. "Today" holds the tickets
 * of today and later; "Old" the earlier ones, newest day first, each day under its date bar.
 */
export type TipView = 'today' | 'old';

export function parseTipView(raw: unknown): TipView {
  return raw === 'old' ? 'old' : 'today';
}

const dayKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: DISPLAY_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** YYYY-MM-DD in Douala time (sortable). */
export function doualaDayKey(at: string | Date | number): string {
  return dayKeyFormatter.format(new Date(at));
}

/** "27.11.2026", the date bar label of the reference capture (same in both languages). */
export function formatDayLabel(dayKey: string): string {
  const [year, month, day] = dayKey.split('-');
  return `${day ?? ''}.${month ?? ''}.${year ?? ''}`;
}

const timeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: DISPLAY_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** "22:00" in Douala time. */
export function formatKickoffTime(iso: string): string {
  return timeFormatter.format(new Date(iso));
}

interface Dated {
  legs: readonly { kickoffAt: string }[];
}

function ticketDay(tip: Dated): string | null {
  const first = Math.min(...tip.legs.map((l) => Date.parse(l.kickoffAt)));
  return Number.isFinite(first) ? doualaDayKey(first) : null;
}

export interface TipDay<T> {
  day: string;
  label: string;
  tips: T[];
}

/**
 * Tickets of one view grouped by day. Today view: today first, then the next days. Old view: the
 * most recent day first. Within a day, earliest kickoff first.
 */
export function groupTipsByDay<T extends Dated>(
  tips: readonly T[],
  view: TipView,
  now: number,
): TipDay<T>[] {
  const today = doualaDayKey(now);
  const days = new Map<string, T[]>();
  for (const tip of tips) {
    const day = ticketDay(tip);
    if (day === null) continue;
    if (view === 'today' ? day < today : day >= today) continue;
    days.set(day, [...(days.get(day) ?? []), tip]);
  }
  const firstKickoff = (tip: T) => Math.min(...tip.legs.map((l) => Date.parse(l.kickoffAt)));
  return [...days.entries()]
    .sort(([a], [b]) => (view === 'today' ? a.localeCompare(b) : b.localeCompare(a)))
    .map(([day, list]) => ({
      day,
      label: formatDayLabel(day),
      tips: [...list].sort((a, b) => firstKickoff(a) - firstKickoff(b)),
    }));
}

/** "2-1" -> ["2", "1"]; no score yet -> ["-", "-"] (reference capture). */
export function splitScore(score: string | null): [string, string] {
  const match = score ? /^(\d{1,3})-(\d{1,3})$/.exec(score) : null;
  return match ? [match[1] ?? '-', match[2] ?? '-'] : ['-', '-'];
}
