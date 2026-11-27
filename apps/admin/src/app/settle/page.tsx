import { formatKickoff } from '@pronostics/shared';
import { ResultBadge } from '@pronostics/ui';
import { AdminShell } from '../../components/admin-shell.tsx';
import { SettleLegForm } from '../../components/settle-leg-form.tsx';
import { ADMIN_MESSAGES } from '../../i18n/messages.ts';
import { getTranslator } from '../../i18n/server.ts';
import { settlementQueue } from '../../lib/settle.ts';
import { loadAdmin } from '../../server/load.ts';

/** M6 "À régler": published tickets with a started match, overdue (> 24 h) first. */
export default async function SettlePage() {
  const { locale, t } = await getTranslator();
  const [tipsRes, sectionsRes] = await Promise.all([
    loadAdmin('listTipsToSettle', {}),
    loadAdmin('listSections', {}),
  ]);
  if (!tipsRes || !sectionsRes) {
    return (
      <AdminShell t={t}>
        <p className="alert">{t('error.forbidden')}</p>
      </AdminShell>
    );
  }
  const titles = new Map(sectionsRes.sections.map((s) => [s.slug, s.title[locale]]));
  const queue = settlementQueue(tipsRes.tips, Date.now());

  return (
    <AdminShell t={t}>
      <h1 className="page-title">{t('settle.title')}</h1>
      <p className="muted">{t('settle.help')}</p>
      {queue.length === 0 ? <p className="panel">{t('settle.empty')}</p> : null}
      {queue.map(({ tip, legs, overdue }) => (
        <section
          key={tip.id}
          className="panel stack"
          aria-label={titles.get(tip.section) ?? tip.section}
        >
          <div className="row">
            <strong>{titles.get(tip.section) ?? tip.section}</strong>
            {overdue ? <span className="badge badge--cancelled">{t('settle.overdue')}</span> : null}
            <ResultBadge result={tip.result} t={t} />
          </div>
          {legs.map((leg) => (
            <div key={leg.position} className="stack">
              <div className="row">
                <span>
                  {t('settle.leg', {
                    home: leg.home,
                    away: leg.away,
                    pick: leg.pick,
                    date: formatKickoff(leg.kickoffAt, locale),
                  })}
                </span>
                <ResultBadge result={leg.result} t={t} />
                {leg.finalScore ? <span className="muted">{leg.finalScore}</span> : null}
              </div>
              {leg.canSettle ? (
                <SettleLegForm
                  id={tip.id}
                  position={leg.position}
                  current={leg.result}
                  currentScore={leg.finalScore}
                  messages={ADMIN_MESSAGES[locale]}
                />
              ) : (
                <p className="muted">{t('settle.notStarted')}</p>
              )}
            </div>
          ))}
        </section>
      ))}
    </AdminShell>
  );
}
