import {
  formatKickoffTime,
  formatOdds,
  splitScore,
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
 * exactly what the subscriber will see (M2). Its messages ship with it. Layout after the reference
 * capture: competition and time, home team / score / status / score / away team, then the pick
 * with its odds. Styles: `@pronostics/ui/tip-card.css`.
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

/** Round status mark between the two scores, with its word underneath (never colour alone). */
function MatchStatus({ result, t }: { result: ResultStatus; t: T }) {
  return (
    <span className={`match__status result--${result}`}>
      <span className="match__status-icon">
        <Icon name={RESULT_ICON[result]} />
      </span>
      <span className="match__status-text">{t(`result.${result}`)}</span>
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
  const accumulator = tip.legs.length > 1;
  // Analysis and confidence sit inside the match card of a single tip; an accumulator gathers
  // them with its total odds and ticket result in one box under its matches.
  const extra =
    tip.analysis || tip.confidence || accumulator ? (
      <div className={accumulator ? 'ticket__footer' : 'match__extra'}>
        {tip.analysis ? <p className="ticket__analysis">{tip.analysis}</p> : null}
        <div className="ticket__facts">
          {accumulator ? (
            <span>
              {t('tips.totalOdds')} <strong>{formatOdds(tip.totalOdds, locale)}</strong>
            </span>
          ) : null}
          {tip.confidence ? <span>{t('tips.confidence', { value: tip.confidence })}</span> : null}
          {accumulator ? <ResultBadge result={tip.result} t={t} /> : null}
        </div>
      </div>
    ) : null;
  return (
    <article className={watermark ? 'ticket tip--watermarked' : 'ticket'}>
      {watermark ? (
        <div className="tip__watermark" aria-hidden="true" data-testid="watermark">
          {Array.from({ length: 12 }, (_, i) => (
            <span key={i}>{watermark}</span>
          ))}
        </div>
      ) : null}
      <ul className="ticket__legs">
        {tip.legs.map((leg, index) => {
          const [homeScore, awayScore] = splitScore(leg.finalScore);
          return (
            <li className="match" key={`${tip.id}-${String(index)}`}>
              <div className="match__top">
                <span className="chip">
                  {leg.sport === 'basketball' ? `${t('sport.basketball')} · ` : ''}
                  {leg.competition}
                </span>
                <time className="chip" dateTime={leg.kickoffAt}>
                  {formatKickoffTime(leg.kickoffAt)}
                </time>
              </div>
              <div className="match__teams">
                <span className="match__team match__team--home">
                  <span className="match__name">{leg.home}</span>
                  <span className="match__shirt match__shirt--home">
                    <Icon name="shirt" />
                  </span>
                </span>
                <span className="match__score" aria-label={t('tips.scoreLabel')}>
                  {homeScore}
                </span>
                <MatchStatus result={leg.result} t={t} />
                <span className="match__score" aria-label={t('tips.scoreLabel')}>
                  {awayScore}
                </span>
                <span className="match__team match__team--away">
                  <span className="match__shirt match__shirt--away">
                    <Icon name="shirt" />
                  </span>
                  <span className="match__name">{leg.away}</span>
                </span>
              </div>
              <p className="match__pick">
                <span className="sr-only">
                  {t('tips.pickLabel', { market: t(`market.${leg.market}`) })}{' '}
                </span>
                <span>{leg.pick}</span>
                <span className="match__odds">
                  <span className="sr-only">{t('tips.odds')} </span>
                  {formatOdds(leg.odds, locale)}
                </span>
              </p>
              {accumulator ? null : extra}
            </li>
          );
        })}
      </ul>
      {accumulator ? extra : null}
    </article>
  );
}
