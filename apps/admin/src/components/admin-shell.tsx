import Link from 'next/link';
import type { ReactNode } from 'react';
import { logoutAction } from '../app/login/actions.ts';
import type { Translate } from '../i18n/messages.ts';

export function AdminShell({ t, children }: { t: Translate; children: ReactNode }) {
  return (
    <>
      <header className="admin-header">
        <p className="admin-header__title">{t('admin.title')}</p>
        <nav className="admin-nav" aria-label={t('nav.label')}>
          <Link className="button button--ghost" href="/tips">
            {t('nav.tips')}
          </Link>
          <Link className="button" href="/tips/new">
            {t('nav.new')}
          </Link>
          <Link className="button button--ghost" href="/tips/bulk">
            {t('nav.bulk')}
          </Link>
          <Link className="button button--ghost" href="/settle">
            {t('nav.settle')}
          </Link>
          <Link className="button button--ghost" href="/notifications">
            {t('nav.notifications')}
          </Link>
          <Link className="button button--ghost" href="/sections">
            {t('nav.sections')}
          </Link>
          <Link className="button button--ghost" href="/codes">
            {t('nav.codes')}
          </Link>
          <Link className="button button--ghost" href="/payouts">
            {t('nav.payouts')}
          </Link>
          <form action={logoutAction}>
            <button type="submit" className="button button--ghost">
              {t('nav.logout')}
            </button>
          </form>
        </nav>
      </header>
      <main className="admin-main">{children}</main>
    </>
  );
}
