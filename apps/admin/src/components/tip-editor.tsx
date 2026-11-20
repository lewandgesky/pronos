'use client';

import {
  createTranslator,
  doualaInputToIso,
  formatOdds,
  marketSchema,
  tipInputSchema,
  totalOdds,
  type AdminSection,
  type Locale,
  type Market,
  type TipInput,
} from '@pronostics/shared';
import { TipCard } from '@pronostics/ui';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { callAdmin } from '../app/actions.ts';
import { errorKey, type Messages } from '../i18n/messages.ts';
import { toPreview } from '../lib/preview.ts';

/** One match of the form; dates are typed in Douala time, odds accept "1,85" or "1.85". */
export interface LegForm {
  sport: 'football' | 'basketball';
  competition: string;
  home: string;
  away: string;
  kickoffLocal: string;
  market: Market;
  pick: string;
  odds: string;
}

export interface EditorInitial {
  id: string | null;
  section: string;
  confidence: number | null;
  analysis: string;
  legs: LegForm[];
}

interface Props {
  initial: EditorInitial;
  sections: AdminSection[];
  locale: Locale;
  messages: Messages;
  defaultKickoff: string;
  defaultPublishAt: string;
  /** Error code carried over after a new draft was saved but could not be published. */
  initialError?: string | null;
}

const MARKETS = marketSchema.options;

function toInput(section: string, confidence: number | null, analysis: string, legs: LegForm[]) {
  return tipInputSchema.safeParse({
    section,
    confidence,
    analysis: analysis.trim() || null,
    legs: legs.map((l) => ({
      sport: l.sport,
      competition: l.competition,
      home: l.home,
      away: l.away,
      kickoffAt: doualaInputToIso(l.kickoffLocal) ?? '',
      market: l.market,
      pick: l.pick,
      odds: Number(l.odds.replace(',', '.')),
    })),
  });
}

export function TipEditor({
  initial,
  sections,
  locale,
  messages,
  defaultKickoff,
  defaultPublishAt,
  initialError = null,
}: Props) {
  const t = createTranslator(messages);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [section, setSection] = useState(initial.section);
  const [confidence, setConfidence] = useState<number | null>(initial.confidence);
  const [analysis, setAnalysis] = useState(initial.analysis);
  const [legs, setLegs] = useState<LegForm[]>(initial.legs);
  const [publishAt, setPublishAt] = useState(defaultPublishAt);
  const [force, setForce] = useState(false);
  const [error, setError] = useState<string | null>(
    initialError ? createTranslator(messages)(errorKey(initialError)) : null,
  );

  const blankLeg = (): LegForm => ({
    sport: section.includes('basketball') ? 'basketball' : 'football',
    competition: '',
    home: '',
    away: '',
    kickoffLocal: defaultKickoff,
    market: '1x2',
    pick: '',
    odds: '',
  });

  const updateLeg = (index: number, patch: Partial<LegForm>) => {
    setLegs((current) => current.map((leg, i) => (i === index ? { ...leg, ...patch } : leg)));
  };

  const parsed = useMemo(
    () => toInput(section, confidence, analysis, legs),
    [section, confidence, analysis, legs],
  );
  const preview = parsed.success ? toPreview(parsed.data) : null;
  const odds = legs.map((l) => Number(l.odds.replace(',', '.'))).filter((o) => o > 1);
  const total = odds.length === legs.length && odds.length > 0 ? totalOdds(odds) : null;
  const threshold = sections.find((s) => s.slug === section)?.minTotalOdds ?? null;

  const submit = (intent: 'draft' | 'publish' | 'schedule') => {
    setError(null);
    if (!parsed.success) {
      setError(t('editor.invalid'));
      return;
    }
    const scheduledAt = doualaInputToIso(publishAt);
    if (intent === 'schedule' && !scheduledAt) {
      setError(t('editor.publishAtInvalid'));
      return;
    }
    const tip: TipInput = parsed.data;
    startTransition(async () => {
      let id = initial.id;
      const saved = id
        ? await callAdmin('updateDraftTip', { ...tip, id })
        : await callAdmin('createTip', tip);
      if (!saved.ok) {
        if (saved.status === 401) router.push('/login?error=expired');
        setError(t(errorKey(saved.code)));
        return;
      }
      if (!id) id = (saved.data as { id: string }).id;

      if (intent !== 'draft') {
        const next =
          intent === 'publish'
            ? await callAdmin('publishTip', { id, force })
            : await callAdmin('scheduleTip', { id, publishAt: scheduledAt, force });
        if (!next.ok) {
          // The draft is saved; keep editing it.
          setError(t(errorKey(next.code)));
          if (!initial.id)
            router.replace(`/tips/${id}/edit?error=${encodeURIComponent(next.code)}`);
          return;
        }
      }
      const status =
        intent === 'publish' ? 'published' : intent === 'schedule' ? 'scheduled' : 'draft';
      router.push(`/tips?status=${status}`);
    });
  };

  return (
    <div className="editor">
      <div className="panel stack">
        <div className="grid-2">
          <label className="field">
            {t('editor.section')}
            <select
              value={section}
              onChange={(e) => {
                setSection(e.target.value);
              }}
            >
              {sections.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.title[locale]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {t('editor.confidence')}
            <select
              value={confidence ?? ''}
              onChange={(e) => {
                setConfidence(e.target.value ? Number(e.target.value) : null);
              }}
            >
              <option value="">{t('editor.none')}</option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>

        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="field">{t('editor.legs')}</legend>
          {legs.map((leg, index) => (
            <div className="leg stack" key={index}>
              <strong>{t('editor.leg', { n: index + 1 })}</strong>
              <div className="grid-2">
                <label className="field">
                  {t('editor.home')}
                  <input
                    value={leg.home}
                    onChange={(e) => {
                      updateLeg(index, { home: e.target.value });
                    }}
                    required
                  />
                </label>
                <label className="field">
                  {t('editor.away')}
                  <input
                    value={leg.away}
                    onChange={(e) => {
                      updateLeg(index, { away: e.target.value });
                    }}
                    required
                  />
                </label>
                <label className="field">
                  {t('editor.competition')}
                  <input
                    value={leg.competition}
                    onChange={(e) => {
                      updateLeg(index, { competition: e.target.value });
                    }}
                    required
                  />
                </label>
                <label className="field">
                  {t('editor.kickoff')}
                  <input
                    type="datetime-local"
                    value={leg.kickoffLocal}
                    onChange={(e) => {
                      updateLeg(index, { kickoffLocal: e.target.value });
                    }}
                    required
                  />
                </label>
                <label className="field">
                  {t('editor.sport')}
                  <select
                    value={leg.sport}
                    onChange={(e) => {
                      updateLeg(index, { sport: e.target.value as LegForm['sport'] });
                    }}
                  >
                    <option value="football">{t('sport.football')}</option>
                    <option value="basketball">{t('sport.basketball')}</option>
                  </select>
                </label>
                <label className="field">
                  {t('editor.market')}
                  <select
                    value={leg.market}
                    onChange={(e) => {
                      updateLeg(index, { market: e.target.value as Market });
                    }}
                  >
                    {MARKETS.map((m) => (
                      <option key={m} value={m}>
                        {t(`market.${m}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  {t('editor.pick')}
                  <input
                    value={leg.pick}
                    onChange={(e) => {
                      updateLeg(index, { pick: e.target.value });
                    }}
                    required
                  />
                </label>
                <label className="field">
                  {t('editor.odds')}
                  <input
                    inputMode="decimal"
                    value={leg.odds}
                    onChange={(e) => {
                      updateLeg(index, { odds: e.target.value });
                    }}
                    required
                  />
                </label>
              </div>
              {legs.length > 1 ? (
                <button
                  type="button"
                  className="button button--ghost"
                  onClick={() => {
                    setLegs((current) => current.filter((_, i) => i !== index));
                  }}
                >
                  {t('editor.removeLeg')}
                </button>
              ) : null}
            </div>
          ))}
          <button
            type="button"
            className="button button--ghost"
            onClick={() => {
              setLegs((c) => [...c, blankLeg()]);
            }}
          >
            {t('editor.addLeg')}
          </button>
        </fieldset>

        <label className="field">
          {t('editor.analysis')}
          <textarea
            value={analysis}
            onChange={(e) => {
              setAnalysis(e.target.value);
            }}
            maxLength={2000}
          />
        </label>

        <p className="muted">
          {total ? t('editor.total', { odds: formatOdds(total, locale) }) : null}
          {threshold ? ` · ${t('editor.threshold', { min: formatOdds(threshold, locale) })}` : null}
        </p>
        {threshold ? (
          <label className="check">
            <input
              type="checkbox"
              checked={force}
              onChange={(e) => {
                setForce(e.target.checked);
              }}
            />
            {t('editor.force')}
          </label>
        ) : null}

        {error ? (
          <p className="alert" role="alert">
            {error}
          </p>
        ) : null}

        <div className="row">
          <button
            type="button"
            className="button"
            disabled={pending}
            onClick={() => {
              submit('publish');
            }}
          >
            {t('editor.publishNow')}
          </button>
          <button
            type="button"
            className="button button--ghost"
            disabled={pending}
            onClick={() => {
              submit('draft');
            }}
          >
            {t('editor.saveDraft')}
          </button>
        </div>
        <div className="grid-2">
          <label className="field">
            {t('editor.publishAt')}
            <input
              type="datetime-local"
              value={publishAt}
              onChange={(e) => {
                setPublishAt(e.target.value);
              }}
            />
          </label>
          <button
            type="button"
            className="button button--ghost"
            style={{ alignSelf: 'end' }}
            disabled={pending}
            onClick={() => {
              submit('schedule');
            }}
          >
            {t('editor.schedule')}
          </button>
        </div>
      </div>

      <section className="preview stack" aria-label={t('editor.preview')}>
        <h2 className="page-title" style={{ color: 'var(--color-tab-active-text)' }}>
          {t('editor.preview')}
        </h2>
        {preview ? (
          <TipCard tip={preview} t={t} locale={locale} />
        ) : (
          <p className="panel">{t('editor.previewEmpty')}</p>
        )}
      </section>
    </div>
  );
}
