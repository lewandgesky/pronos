import { isoToDoualaInput, type AdminTip } from '@pronostics/shared';
import type { EditorInitial } from '../components/tip-editor.tsx';

const QUARTER = 15 * 60 * 1000;

/** Next quarter hour after `now + offset`, as a Douala datetime-local value (server-computed). */
export function defaultLocal(now: number, offsetMs: number): string {
  return isoToDoualaInput(new Date(Math.ceil((now + offsetMs) / QUARTER) * QUARTER).toISOString());
}

export function newTipInitial(section: string, kickoffLocal: string): EditorInitial {
  return {
    id: null,
    section,
    confidence: null,
    analysis: '',
    legs: [
      {
        sport: section.includes('basketball') ? 'basketball' : 'football',
        competition: '',
        home: '',
        away: '',
        kickoffLocal,
        market: '1x2',
        pick: '',
        odds: '',
      },
    ],
  };
}

export function editInitial(tip: AdminTip): EditorInitial {
  return {
    id: tip.id,
    section: tip.section,
    confidence: tip.confidence,
    analysis: tip.analysis ?? '',
    legs: tip.legs.map((l) => ({
      sport: l.sport,
      competition: l.competition,
      home: l.home,
      away: l.away,
      kickoffLocal: isoToDoualaInput(l.kickoffAt),
      market: l.market,
      pick: l.pick,
      odds: String(l.odds),
    })),
  };
}
