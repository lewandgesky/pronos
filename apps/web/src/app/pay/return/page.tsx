import type { Metadata } from 'next';
import { AppShell } from '../../../components/app-shell.tsx';
import { PaymentStatusView } from '../../../components/payment-status.tsx';
import { messagesFor } from '../../../i18n/messages.ts';
import { getTranslator } from '../../../i18n/server.ts';

interface Props {
  searchParams: Promise<{ order?: string }>;
}

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslator();
  return { title: t('payReturn.title') };
}

/** Return page after the provider (§2): polls the order status until it is settled. */
export default async function PayReturnPage({ searchParams }: Props) {
  const { locale, t } = await getTranslator();
  const { order } = await searchParams;
  const orderId = order && /^[0-9a-f-]{36}$/i.test(order) ? order : null;
  return (
    <AppShell t={t} active="package">
      <h1 className="page-title">{t('payReturn.title')}</h1>
      <PaymentStatusView orderId={orderId} messages={messagesFor(locale)} />
    </AppShell>
  );
}
