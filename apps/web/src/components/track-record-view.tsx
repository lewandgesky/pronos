import { formatKickoff, type Locale, type TrackRecord } from '@pronostics/shared';
import { ResultBadge } from '@pronostics/ui';
import type { Translate } from '../i18n/messages.ts';

/**
 * Public track record (M6). Every number comes from the database (fn_track_record). Won, lost
 * and void are shown with an icon AND a word, never by colour alone (WCAG 1.4.1).
 */
export function TrackRecordView({
  record,
  titles,
  t,
  locale,
}: {
  record: TrackRecord;
  titles: ReadonlyMap<string, string>;
  t: Translate;
  locale: Locale;
}) {
  const periods = [
    { key: 'd7', label: t('record.d7'), value: record.d7 },
    { key: 'd30', label: t('record.d30'), value: record.d30 },
    { key: 'all', label: t('record.all'), value: record.all },
  ] as const;
  const odds = new Intl.NumberFormat(locale === 'fr' ? 'fr-FR' : 'en-GB', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const pct = new Intl.NumberFormat(locale === 'fr' ? 'fr-FR' : 'en-GB', {
    maximumFractionDigits: 1,
  });

  return (
    <div className="stack">
      <ul className="record-rates" aria-label={t('record.rates')}>
        {periods.map(({ key, label, value }) => (
          <li key={key} className="panel record-rate">
            <span className="record-rate__label">{label}</span>
            <strong className="record-rate__value">
              {value.rate === null ? t('record.none') : `${pct.format(value.rate)} %`}
            </strong>
            <span className="record-rate__detail">
              {t('record.detail', { won: String(value.won), settled: String(value.settled) })}
            </span>
          </li>
        ))}
      </ul>
      <section className="panel" aria-labelledby="record-recent">
        <h2 id="record-recent">{t('record.recent')}</h2>
        <p className="record-method">{t('record.method')}</p>
        {record.recent.length === 0 ? (
          <p>{t('record.empty')}</p>
        ) : (
          <ul className="record-list">
            {record.recent.map((r) => (
              <li key={`${r.publishedAt}-${r.section}`} className="record-item">
                <ResultBadge result={r.result} t={t} />
                <span className="record-item__text">
                  <strong>{titles.get(r.section) ?? r.section}</strong>
                  <span className="muted">
                    {t('record.line', {
                      date: formatKickoff(r.publishedAt, locale),
                      odds: odds.format(r.totalOdds),
                      legs: String(r.legs),
                    })}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
