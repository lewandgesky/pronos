import { formatKickoff, tipStatusSchema, type TipStatus } from '@pronostics/shared';
import { TipCard } from '@pronostics/ui';
import Link from 'next/link';
import { AdminShell } from '../../components/admin-shell.tsx';
import { TipActions } from '../../components/tip-actions.tsx';
import { ADMIN_MESSAGES } from '../../i18n/messages.ts';
import { getTranslator } from '../../i18n/server.ts';
import { toPreview } from '../../lib/preview.ts';
import { settlementQueue } from '../../lib/settle.ts';
import { loadAdmin } from '../../server/load.ts';

interface Props {
  searchParams: Promise<{ status?: string }>;
}

const FILTERS: (TipStatus | 'all')[] = ['all', 'draft', 'scheduled', 'published', 'cancelled'];

export default async function TipsPage({ searchParams }: Props) {
  const { locale, t } = await getTranslator();
  const parsed = tipStatusSchema.safeParse((await searchParams).status);
  const status = parsed.success ? parsed.data : undefined;

  const [tipsRes, sectionsRes, toSettleRes] = await Promise.all([
    loadAdmin('listTips', status ? { status } : {}),
    loadAdmin('listSections', {}),
    loadAdmin('listTipsToSettle', {}),
  ]);
  // M6: reminder for tickets with a match unsettled more than 24 h after kickoff.
  const overdue = toSettleRes
    ? settlementQueue(toSettleRes.tips, Date.now()).filter((e) => e.overdue).length
    : 0;
  if (!tipsRes || !sectionsRes) {
    return (
      <AdminShell t={t}>
        <p className="alert">{t('error.forbidden')}</p>
      </AdminShell>
    );
  }
  const titles = new Map(sectionsRes.sections.map((s) => [s.slug, s.title[locale]]));

  return (
    <AdminShell t={t}>
      <h1 className="page-title">{t('tips.title')}</h1>
      {overdue > 0 ? (
        <p className="alert" role="status">
          {t('settle.reminder', { count: String(overdue) })}{' '}
          <Link href="/settle">{t('settle.reminderLink')}</Link>
        </p>
      ) : null}
      <nav className="filters" aria-label={t('filter.label')}>
        {FILTERS.map((f) => (
          <Link
            key={f}
            className={(status ?? 'all') === f ? 'button' : 'button button--ghost'}
            href={f === 'all' ? '/tips' : `/tips?status=${f}`}
            aria-current={(status ?? 'all') === f ? 'page' : undefined}
          >
            {t(`filter.${f}`)}
          </Link>
        ))}
      </nav>

      {tipsRes.tips.length === 0 ? <p className="panel">{t('tips.empty')}</p> : null}

      {tipsRes.tips.map((tip) => {
        const preview = toPreview(tip, tip.publishedAt ?? undefined);
        return (
          <section
            key={tip.id}
            className="panel stack"
            aria-label={titles.get(tip.section) ?? tip.section}
          >
            <div className="row">
              <span className={`badge badge--${tip.status}`}>{t(`status.${tip.status}`)}</span>
              <strong>{titles.get(tip.section) ?? tip.section}</strong>
            </div>
            {tip.status === 'scheduled' && tip.publishAt ? (
              <p className="muted">
                {t('tips.scheduledFor', { date: formatKickoff(tip.publishAt, locale) })}
              </p>
            ) : null}
            {tip.publishedAt ? (
              <p className="muted">
                {t('tips.publishedAt', { date: formatKickoff(tip.publishedAt, locale) })}
              </p>
            ) : null}
            {tip.cancelledReason ? (
              <p className="muted">{t('tips.cancelReason', { reason: tip.cancelledReason })}</p>
            ) : null}
            {preview ? (
              <TipCard tip={preview} t={t} locale={locale} />
            ) : (
              <p className="muted">{t('editor.previewEmpty')}</p>
            )}
            <TipActions
              id={tip.id}
              status={tip.status}
              analysis={tip.analysis}
              notifyOnPublish={tip.notifyOnPublish}
              messages={ADMIN_MESSAGES[locale]}
            />
          </section>
        );
      })}
    </AdminShell>
  );
}
