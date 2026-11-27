import { formatKickoff } from '@pronostics/shared';
import { AdminShell } from '../../components/admin-shell.tsx';
import { NotificationForm } from '../../components/notification-form.tsx';
import { ADMIN_MESSAGES } from '../../i18n/messages.ts';
import { getTranslator } from '../../i18n/server.ts';
import { loadAdmin } from '../../server/load.ts';

/** §8.3 Notifications (M7): send or program, audience, history with delivery counts. */
export default async function NotificationsPage() {
  const { locale, t } = await getTranslator();
  const res = await loadAdmin('listNotifications', {});
  if (!res) {
    return (
      <AdminShell t={t}>
        <p className="alert">{t('error.forbidden')}</p>
      </AdminShell>
    );
  }
  return (
    <AdminShell t={t}>
      <h1 className="page-title">{t('notif.title')}</h1>
      <p className="muted">{t('notif.help')}</p>
      <NotificationForm messages={ADMIN_MESSAGES[locale]} />
      <section className="panel stack" aria-label={t('notif.history')}>
        <h2>{t('notif.history')}</h2>
        {res.notifications.length === 0 ? <p>{t('notif.empty')}</p> : null}
        <ul className="stack">
          {res.notifications.map((n) => (
            <li key={n.id} className="stack">
              <div className="row">
                <span className="badge">{t(`notif.kind.${n.kind}`)}</span>
                <strong>{n.title[locale]}</strong>
                <span className="muted">{n.body[locale]}</span>
              </div>
              <p className="muted">
                {t('notif.line', {
                  audience: n.audience,
                  when: n.scheduledAt ? formatKickoff(n.scheduledAt, locale) : '-',
                })}{' '}
                {n.sentAt
                  ? n.delivery
                    ? t('notif.delivery', {
                        sent: String(n.delivery.sent),
                        failed: String(n.delivery.failed),
                        purged: String(n.delivery.purged),
                      })
                    : t('notif.sending')
                  : t('notif.waiting')}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </AdminShell>
  );
}
