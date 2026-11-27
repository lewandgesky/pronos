import type { AdminTip, ResultStatus } from '@pronostics/shared';
import { describe, expect, it } from 'vitest';
import { settlementQueue, ticketResult } from './settle.ts';

const NOW = Date.parse('2026-11-27T12:00:00Z');
const HOUR = 3_600_000;

function tip(id: string, kickoffsAgoHours: number[], extra: Partial<AdminTip> = {}): AdminTip {
  return {
    id,
    section: 'football-tips',
    status: 'published',
    publishAt: null,
    publishedAt: new Date(NOW - 48 * HOUR).toISOString(),
    confidence: 3,
    analysis: null,
    result: 'pending',
    cancelledReason: null,
    notifyOnPublish: false,
    legs: kickoffsAgoHours.map((h, i) => ({
      sport: 'football',
      competition: 'L',
      home: `H${String(i + 1)}`,
      away: `A${String(i + 1)}`,
      kickoffAt: new Date(NOW - h * HOUR).toISOString(),
      market: '1x2',
      pick: '1',
      odds: 1.5,
      result: 'pending',
      finalScore: null,
    })),
    ...extra,
  };
}

describe('ticketResult (same rule as fn_ticket_result, T-08)', () => {
  it.each<[ResultStatus[], ResultStatus]>([
    [['won', 'lost', 'pending'], 'lost'],
    [['void', 'void'], 'void'],
    [['won', 'pending'], 'pending'],
    [['won', 'void'], 'won'],
    [[], 'pending'],
  ])('%j -> %s', (legs, expected) => {
    expect(ticketResult(legs)).toBe(expected);
  });
});

describe('settlementQueue (À régler)', () => {
  it('lists published pending tickets with a started match, overdue first', () => {
    const queue = settlementQueue(
      [
        tip('recent', [2]),
        tip('overdue', [30]),
        tip('future', [-3]),
        tip('draft', [30], { status: 'draft' }),
        tip('settled', [30], { result: 'won' }),
      ],
      NOW,
    );
    expect(queue.map((e) => [e.tip.id, e.overdue])).toEqual([
      ['overdue', true],
      ['recent', false],
    ]);
  });

  it('marks which matches of an accumulator can be settled already', () => {
    const [entry] = settlementQueue([tip('acca', [3, -2])], NOW);
    expect(entry?.legs.map((l) => [l.position, l.canSettle])).toEqual([
      [1, true],
      [2, false],
    ]);
  });

  it('a match settled more than 24 h after kickoff no longer makes the ticket overdue', () => {
    const t = tip('acca', [30, 1]);
    const first = t.legs[0];
    if (first) first.result = 'won';
    expect(settlementQueue([t], NOW)[0]?.overdue).toBe(false);
  });
});
