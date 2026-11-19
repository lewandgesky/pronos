import { formatXaf } from '@pronostics/shared';
import type { Metadata } from 'next';
import { AppShell } from '../../components/app-shell.tsx';
import { getTranslator } from '../../i18n/server.ts';
import { getContentRepository } from '../../server/content/index.ts';
import { listPlans } from '../../server/content/service.ts';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslator();
  return { title: t('package.title') };
}

/** Offers read from `plans` (prices are never hard-coded). Payment arrives in M3. */
export default async function PackagePage() {
  const { locale, t } = await getTranslator();
  const plans = await listPlans(getContentRepository());
  return (
    <AppShell t={t} active="package">
      <h1 className="page-title">{t('package.title')}</h1>
      <div className="stack">
        {plans.map((plan) => {
          const featured = plan.code === 'monthly';
          return (
            <section
              key={plan.code}
              className={featured ? 'panel plan plan--featured' : 'panel plan'}
            >
              {featured ? <span className="plan__badge">{t('package.featured')}</span> : null}
              <h2 className="plan__name">{t(`package.${plan.code}`)}</h2>
              <p className="plan__price">{formatXaf(plan.priceXaf, locale)}</p>
              <p>{t('package.duration', { days: plan.durationDays })}</p>
              <button type="button" className="button" disabled>
                {t('package.soon')}
              </button>
            </section>
          );
        })}
      </div>
    </AppShell>
  );
}
