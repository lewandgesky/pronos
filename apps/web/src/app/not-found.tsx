import Link from 'next/link';
import { AppShell } from '../components/app-shell.tsx';
import { getTranslator } from '../i18n/server.ts';

export default async function NotFound() {
  const { t } = await getTranslator();
  return (
    <AppShell t={t} active={null}>
      <div className="panel offline">
        <h1>{t('notFound.title')}</h1>
        <Link className="button" href="/">
          {t('notFound.back')}
        </Link>
      </div>
    </AppShell>
  );
}
