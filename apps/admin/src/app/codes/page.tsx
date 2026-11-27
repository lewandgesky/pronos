import { formatXaf } from '@pronostics/shared';
import { AdminShell } from '../../components/admin-shell.tsx';
import { CreateReferralCodeForm, EditReferralCodeForm } from '../../components/referral-forms.tsx';
import { ADMIN_MESSAGES } from '../../i18n/messages.ts';
import { getTranslator } from '../../i18n/server.ts';
import { loadAdmin } from '../../server/load.ts';

/** §8.3 Promo codes (M5, super_admin): creator and ambassador codes, their stats and rates. */
export default async function CodesPage() {
  const { locale, t } = await getTranslator();
  const res = await loadAdmin('listReferralCodes', {});
  if (!res) {
    return (
      <AdminShell t={t}>
        <p className="alert">{t('error.forbidden')}</p>
      </AdminShell>
    );
  }
  const xaf = (amount: number) => formatXaf(amount, locale);

  return (
    <AdminShell t={t}>
      <h1 className="page-title">{t('codes.title')}</h1>
      <CreateReferralCodeForm messages={ADMIN_MESSAGES[locale]} />
      {res.codes.length === 0 ? <p className="panel">{t('codes.empty')}</p> : null}
      {res.codes.map((code) => (
        <section key={code.code} className="panel stack" aria-label={code.code}>
          <div className="row">
            <strong>{code.code}</strong>
            <span className={code.active ? 'badge badge--published' : 'badge badge--cancelled'}>
              {t(code.active ? 'codes.active' : 'codes.inactive')}
            </span>
            <span className="muted">
              {t(code.rates.kind === 'creator' ? 'codes.kind.creator' : 'codes.kind.ambassador')}
              {' · '}
              {code.ownerName}
            </span>
          </div>
          <p className="muted">{t('codes.link', { url: `/c/${code.code}` })}</p>
          <p className="muted">
            {code.rates.kind === 'creator'
              ? t('codes.rates.creator', {
                  first: String(code.rates.firstPct),
                  renewal: String(code.rates.renewalPct),
                  cap: String(code.capWeeks),
                })
              : t('codes.rates.ambassador', {
                  weekly: xaf(code.rates.firstFlatWeeklyXaf),
                  monthly: xaf(code.rates.firstFlatMonthlyXaf),
                  renewal: xaf(code.rates.renewalFlatWeeklyXaf),
                  cap: String(code.capWeeks),
                })}
          </p>
          <p>
            {t('codes.stats', {
              total: String(code.totalReferrals),
              active: String(code.activeReferrals),
              revenue: xaf(code.revenueXaf),
            })}
          </p>
          <p>
            {t('codes.balances', {
              pending: xaf(code.pendingXaf),
              available: xaf(code.availableXaf),
              frozen: xaf(code.frozenXaf),
              paid: xaf(code.paidXaf),
            })}
          </p>
          <p className="muted">{t(code.hasOwnerPhone ? 'codes.hasPhone' : 'codes.noPhone')}</p>
          <details>
            <summary>{t('action.edit')}</summary>
            <EditReferralCodeForm code={code} messages={ADMIN_MESSAGES[locale]} />
          </details>
        </section>
      ))}
    </AdminShell>
  );
}
