import { formatKickoff, formatXaf } from '@pronostics/shared';
import { AdminShell } from '../../components/admin-shell.tsx';
import { CreatePayoutButton, MarkPayoutPaidForm } from '../../components/referral-forms.tsx';
import { ADMIN_MESSAGES } from '../../i18n/messages.ts';
import { getTranslator } from '../../i18n/server.ts';
import { loadAdmin } from '../../server/load.ts';

/** §8.3 Commissions and payouts (M5, super_admin). Transfers are manual in V1 (phase 2: API). */
export default async function PayoutsPage() {
  const { locale, t } = await getTranslator();
  const [codesRes, payoutsRes, commissionsRes] = await Promise.all([
    loadAdmin('listReferralCodes', {}),
    loadAdmin('listPayouts', {}),
    loadAdmin('listCommissions', {}),
  ]);
  if (!codesRes || !payoutsRes || !commissionsRes) {
    return (
      <AdminShell t={t}>
        <p className="alert">{t('error.forbidden')}</p>
      </AdminShell>
    );
  }
  const xaf = (amount: number) => formatXaf(amount, locale);
  const payable = codesRes.codes.filter((c) => c.payableXaf >= payoutsRes.minPayoutXaf);

  return (
    <AdminShell t={t}>
      <h1 className="page-title">{t('payouts.title')}</h1>
      <p className="muted">{t('payouts.manual')}</p>

      <section className="panel stack" aria-label={t('payouts.payable')}>
        <h2>{t('payouts.payable')}</h2>
        <p className="muted">{t('payouts.min', { amount: xaf(payoutsRes.minPayoutXaf) })}</p>
        {payable.length === 0 ? <p>{t('payouts.none')}</p> : null}
        {payable.map((code) => (
          <div key={code.code} className="row">
            <strong>{code.code}</strong>
            <span className="muted">{code.ownerName}</span>
            <CreatePayoutButton
              code={code.code}
              label={t('payouts.create', { amount: xaf(code.payableXaf) })}
              messages={ADMIN_MESSAGES[locale]}
            />
          </div>
        ))}
      </section>

      <section className="panel stack" aria-label={t('payouts.list')}>
        <h2>{t('payouts.list')}</h2>
        {payoutsRes.payouts.length === 0 ? <p>{t('payouts.empty')}</p> : null}
        {payoutsRes.payouts.map((p) => (
          <div key={p.id} className="stack">
            <div className="row">
              <span
                className={
                  p.status === 'paid' ? 'badge badge--published' : 'badge badge--scheduled'
                }
              >
                {t(`payouts.status.${p.status}`)}
              </span>
              <span>
                {t('payouts.line', {
                  code: p.code,
                  amount: xaf(p.amountXaf),
                  count: String(p.commissions),
                  date: formatKickoff(p.createdAt, locale),
                })}
              </span>
            </div>
            {p.status === 'requested' ? (
              <MarkPayoutPaidForm id={p.id} messages={ADMIN_MESSAGES[locale]} />
            ) : null}
            {p.paidAt ? (
              <p className="muted">
                {t('payouts.paidAt', { date: formatKickoff(p.paidAt, locale) })}
                {p.providerRef ? ` · ${p.providerRef}` : ''}
              </p>
            ) : null}
          </div>
        ))}
      </section>

      <section className="panel stack" aria-label={t('commissions.title')}>
        <h2>{t('commissions.title')}</h2>
        {commissionsRes.commissions.length === 0 ? <p>{t('commissions.empty')}</p> : null}
        <ul className="stack">
          {commissionsRes.commissions.map((c) => (
            <li key={c.id} className="row">
              <span className="badge">{t(`commissions.status.${c.status}`)}</span>
              <span>
                {t('commissions.line', {
                  code: c.code,
                  amount: xaf(c.amountXaf),
                  weeks: String(c.weeks),
                  date: formatKickoff(c.availableAt, locale),
                })}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </AdminShell>
  );
}
