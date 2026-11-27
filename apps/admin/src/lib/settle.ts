import type { AdminTip, ResultStatus } from '@pronostics/shared';

/**
 * M6 helpers for the "À régler" screen. The database stays the reference: admin_settle_leg checks
 * kickoff, state and reason again, and the ticket result is derived there by trigger (T-08).
 */

/** A ticket with a match still unsettled more than 24 h after its kickoff (dashboard reminder). */
export const OVERDUE_MS = 24 * 60 * 60 * 1000;

/** Same rule as fn_ticket_result (§7.5), for the dev stand-in only. */
export function ticketResult(results: readonly ResultStatus[]): ResultStatus {
  if (results.length === 0) return 'pending';
  if (results.includes('lost')) return 'lost';
  if (results.every((r) => r === 'void')) return 'void';
  if (results.includes('pending')) return 'pending';
  return 'won';
}

export interface SettleLeg {
  position: number;
  home: string;
  away: string;
  kickoffAt: string;
  pick: string;
  result: ResultStatus;
  finalScore: string | null;
  /** The match has started: it can be settled (or corrected, with a reason). */
  canSettle: boolean;
}

export interface SettleEntry {
  tip: AdminTip;
  legs: SettleLeg[];
  overdue: boolean;
}

/**
 * Published tickets still pending with at least one match started, overdue ones first, then the
 * oldest kickoff first. Legs keep their position (1-based, the order stored in the database).
 */
export function settlementQueue(tips: readonly AdminTip[], now: number): SettleEntry[] {
  const entries: (SettleEntry & { firstKickoff: number })[] = [];
  for (const tip of tips) {
    if (tip.status !== 'published' || tip.result !== 'pending') continue;
    const legs = tip.legs.map((l, i) => ({
      position: i + 1,
      home: l.home,
      away: l.away,
      kickoffAt: l.kickoffAt,
      pick: l.pick,
      result: l.result,
      finalScore: l.finalScore,
      canSettle: Date.parse(l.kickoffAt) <= now,
    }));
    if (!legs.some((l) => l.canSettle)) continue;
    const overdue = legs.some(
      (l) => l.result === 'pending' && Date.parse(l.kickoffAt) <= now - OVERDUE_MS,
    );
    const firstKickoff = Math.min(...legs.map((l) => Date.parse(l.kickoffAt)));
    entries.push({ tip, legs, overdue, firstKickoff });
  }
  return entries
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.firstKickoff - b.firstKickoff)
    .map(({ firstKickoff: _firstKickoff, ...entry }) => entry);
}
