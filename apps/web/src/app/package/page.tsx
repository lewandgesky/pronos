import type { Metadata } from 'next';
import { AppShell } from '../../components/app-shell.tsx';
import { PaymentForm } from '../../components/payment-form.tsx';
import { messagesFor } from '../../i18n/messages.ts';
import { getTranslator } from '../../i18n/server.ts';
import { getContentRepository } from '../../server/content/index.ts';
import { listPlans } from '../../server/content/service.ts';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslator();
  return { title: t('package.title') };
}

/** Offers read from `plans` (prices never hard-coded) and Mobile Money payment (M3). */
export default async function PackagePage() {
  const { locale, t } = await getTranslator();
  const plans = await listPlans(getContentRepository());
  return (
    <AppShell t={t} active="package">
      <h1 className="page-title">{t('package.title')}</h1>
      <PaymentForm plans={plans} locale={locale} messages={messagesFor(locale)} />
    </AppShell>
  );
}
