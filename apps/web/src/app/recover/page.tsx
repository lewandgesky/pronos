import type { Metadata } from 'next';
import { AppShell } from '../../components/app-shell.tsx';
import { RecoverForm } from '../../components/recover-form.tsx';
import { messagesFor } from '../../i18n/messages.ts';
import { getTranslator } from '../../i18n/server.ts';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslator();
  return { title: t('recover.title') };
}

/** §2 /recover: account recovery by proof of possession of the number (O-05). */
export default async function RecoverPage() {
  const { locale, t } = await getTranslator();
  return (
    <AppShell t={t} active="settings">
      <h1 className="page-title">{t('recover.title')}</h1>
      <RecoverForm messages={messagesFor(locale)} />
    </AppShell>
  );
}
