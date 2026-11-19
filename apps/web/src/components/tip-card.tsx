import {
  formatKickoff,
  formatOdds,
  type Locale,
  type ResultStatus,
  type TipDto,
} from '@pronostics/shared';
import { Icon } from '@pronostics/ui';
import type { Translate } from '../i18n/messages.ts';

const RESULT_ICON: Record<ResultStatus, string> = {
  won: 'check',
  lost: 'cross',
  void: 'minus',
  pending: 'clock',
};

/** §11: a result is never carried by colour alone: icon + text. */
export function ResultBadge({ result, t }: { result: ResultStatus; t: Translate }) {
  return (
    <span className={`result result--${result}`}>
      <Icon name={RESULT_ICON[result]} />
      {t(`result.${result}`)}
    </span>
  );
}

export function TipCard({ tip, t, locale }: { tip: TipDto; t: Translate; locale: Locale }) {
  return (
    <article className="panel tip">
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
