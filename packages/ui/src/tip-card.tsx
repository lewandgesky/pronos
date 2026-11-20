import {
  formatKickoff,
  formatOdds,
  type Locale,
  type ResultStatus,
  type TipDto,
  type TranslateFn,
} from '@pronostics/shared';
import en from '../messages/tip.en.json' with { type: 'json' };
import fr from '../messages/tip.fr.json' with { type: 'json' };
import { Icon } from './icons.tsx';

/**
 * Tip card shared by the web app (subscriber view) and the admin preview, so the editor sees
 * exactly what the subscriber will see (M2). Its messages ship with it.
 */
export type TipMessageKey = keyof typeof fr;
export const TIP_MESSAGES: Record<Locale, Record<TipMessageKey, string>> = { fr, en };
type T = TranslateFn<TipMessageKey>;

const RESULT_ICON: Record<ResultStatus, string> = {
  won: 'check',
  lost: 'cross',
  void: 'minus',
  pending: 'clock',
};

/** §11: a result is never carried by colour alone: icon + text. */
export function ResultBadge({ result, t }: { result: ResultStatus; t: T }) {
  return (
    <span className={`result result--${result}`}>
      <Icon name={RESULT_ICON[result]} />
      {t(`result.${result}`)}
    </span>
  );
}

/**
 * `watermark` (§7.6, VIP only): the session code repeated faintly in diagonal over the card. It is
 * decorative for assistive technologies and deters screenshots being resold; it does not prevent.
 */
export function TipCard({
  tip,
  t,
  locale,
  watermark,
}: {
  tip: TipDto;
  t: T;
  locale: Locale;
  watermark?: string;
}) {
  return (
    <article className={watermark ? 'panel tip tip--watermarked' : 'panel tip'}>
      {watermark ? (
        <div className="tip__watermark" aria-hidden="true" data-testid="watermark">
          {Array.from({ length: 12 }, (_, i) => (
            <span key={i}>{watermark}</span>
          ))}
        </div>
      ) : null}
      <ul className="tip__legs">
        {tip.legs.map((leg, index) => (
          <li className="tip__leg" key={`${tip.id}-${String(index)}`}>
            <span className="tip__meta">
              {t(`sport.${leg.sport}`)} · {leg.competition} ·{' '}
              <time dateTime={leg.kickoffAt}>{formatKickoff(leg.kickoffAt, locale)}</time>
            </span>
            <span className="tip__match">
              {t('tips.match', { home: leg.home, away: leg.away })}
            </span>
            <span className="tip__pick">
              <span>
                {t('tips.pickLabel', { market: t(`market.${leg.market}`) })}{' '}
                <strong>{leg.pick}</strong>
              </span>
              <span>
                {t('tips.odds')} <strong>{formatOdds(leg.odds, locale)}</strong>
              </span>
            </span>
            {leg.finalScore ? (
              <span className="tip__meta">{t('tips.score', { score: leg.finalScore })}</span>
            ) : null}
          </li>
        ))}
      </ul>
      {tip.analysis ? <p className="tip__analysis">{tip.analysis}</p> : null}
      <div className="tip__footer">
        <span>
          {t('tips.totalOdds')} <strong>{formatOdds(tip.totalOdds, locale)}</strong>
        </span>
        {tip.confidence ? <span>{t('tips.confidence', { value: tip.confidence })}</span> : null}
        <ResultBadge result={tip.result} t={t} />
      </div>
    </article>
  );
}
