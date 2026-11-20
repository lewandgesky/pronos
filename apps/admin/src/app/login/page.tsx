import Link from 'next/link';
import { getTranslator } from '../../i18n/server.ts';
import { getAdminEnv, isDevMode } from '../../server/env.ts';
import { loginAction } from './actions.ts';

interface Props {
  searchParams: Promise<{ error?: string }>;
}

const ERRORS = {
  invalid: 'login.error.invalid',
  locked: 'login.error.locked',
  expired: 'login.error.expired',
} as const;

export default async function LoginPage({ searchParams }: Props) {
  const { t } = await getTranslator();
  const { error } = await searchParams;
  const env = getAdminEnv();

  return (
    <main className="admin-main">
      <h1 className="page-title">{t('login.title')}</h1>
      {isDevMode(env) && env.ADMIN_DEV_MODE !== 'off' ? (
        <div className="notice stack">
          <p>{t('login.dev', { role: t(`role.${env.ADMIN_DEV_MODE}`) })}</p>
          <Link className="button" href="/tips">
            {t('login.devContinue')}
          </Link>
        </div>
      ) : (
        <form action={loginAction} className="panel stack">
          {error && error in ERRORS ? (
            <p className="alert" role="alert">
              {t(ERRORS[error as keyof typeof ERRORS])}
            </p>
          ) : null}
          <label className="field">
            {t('login.email')}
            <input type="email" name="email" autoComplete="username" required />
          </label>
          <label className="field">
            {t('login.password')}
            <input type="password" name="password" autoComplete="current-password" required />
          </label>
          <button type="submit" className="button">
            {t('login.submit')}
          </button>
        </form>
      )}
    </main>
  );
}
