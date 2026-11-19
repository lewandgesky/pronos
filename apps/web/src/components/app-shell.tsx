import { Icon } from '@pronostics/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Translate } from '../i18n/messages.ts';

export type Tab = 'free' | 'vip' | 'package' | 'settings';

const TABS: {
  tab: Tab;
  href: string;
  icon: string;
  label: 'nav.free' | 'nav.vip' | 'nav.package' | 'nav.settings';
}[] = [
  { tab: 'free', href: '/', icon: 'runner', label: 'nav.free' },
  { tab: 'vip', href: '/vip', icon: 'trophy', label: 'nav.vip' },
  { tab: 'package', href: '/package', icon: 'gift', label: 'nav.package' },
  { tab: 'settings', href: '/settings', icon: 'gear', label: 'nav.settings' },
];

/**
 * Header + content + 4-tab bottom bar (§2). Server component: the active tab is passed by each
 * page, so the navigation ships no client JavaScript.
 */
export function AppShell({
  t,
  active,
  children,
}: {
  t: Translate;
  active: Tab | null;
  children: ReactNode;
}) {
  return (
    <>
      <header className="app-header">
        <p className="app-header__title">{t('app.title')}</p>
      </header>
      <main className="app-main" id="main">
        {children}
      </main>
      <nav className="bottom-nav" aria-label={t('nav.label')}>
        <ul className="bottom-nav__list">
          {TABS.map(({ tab, href, icon, label }) => (
            <li key={tab}>
              <Link
                href={href}
                className={
                  tab === 'settings'
                    ? 'bottom-nav__link bottom-nav__link--settings'
                    : 'bottom-nav__link'
                }
                aria-current={tab === active ? 'page' : undefined}
                aria-label={tab === 'settings' ? t(label) : undefined}
              >
                <Icon name={icon} />
                {tab === 'settings' ? null : <span>{t(label)}</span>}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
