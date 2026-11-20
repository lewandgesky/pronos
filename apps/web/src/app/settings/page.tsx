import { LOCALES } from '@pronostics/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AppShell } from '../../components/app-shell.tsx';
import { SubscriptionPanel } from '../../components/subscription-panel.tsx';
import { messagesFor } from '../../i18n/messages.ts';
import { getTranslator } from '../../i18n/server.ts';
import { setLocaleAction } from './actions.ts';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslator();
  return { title: t('settings.title') };
}

/** M1 settings: language. Subscription, devices, recovery and install arrive in M4/M7. */
export default async function SettingsPage() {
  const { locale, t } = await getTranslator();
  return (
    <AppShell t={t} active="settings">
      <h1 className="page-title">{t('settings.title')}</h1>
      <div className="stack">
        <section className="panel" aria-labelledby="language-title">
          <h2 id="language-title">{t('settings.language')}</h2>
          <form action={setLocaleAction} className="language-form">
            {LOCALES.map((option) => (
              <button
                key={option}
                type="submit"
                name="locale"
                value={option}
                className={option === locale ? 'button' : 'button button--ghost'}
                aria-pressed={option === locale}
                lang={option}
              >
                {t(`settings.language.${option}`)}
              </button>
            ))}
          </form>
        </section>
        <SubscriptionPanel locale={locale} messages={messagesFor(locale)} />
        <section className="panel" aria-labelledby="legal-title">
          <h2 id="legal-title">{t('settings.legal')}</h2>
          <Link href="/s/privacy-policy">{t('settings.privacy')}</Link>
        </section>
      </div>
    </AppShell>
  );
}
