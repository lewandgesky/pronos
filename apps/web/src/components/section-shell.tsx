import type { TipView } from '@pronostics/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Translate } from '../i18n/messages.ts';

/**
 * Layout of a tips section, after the reference capture: a dark top bar (back, section title,
 * Refresh) and, at the bottom, the two tabs "Today tips" / "Old tips". Server component: the tabs
 * are plain links (?view=old), so no client JavaScript ships.
 */
export function SectionShell({
  t,
  slug,
  title,
  tier,
  view,
  children,
}: {
  t: Translate;
  slug: string;
  title: string;
  tier: 'free' | 'vip';
  view: TipView;
  children: ReactNode;
}) {
  const base = `/s/${slug}`;
  const current = view === 'old' ? `${base}?view=old` : base;
  return (
    <div className={`section-page section-page--${tier}`}>
      <header className="section-bar">
        <Link className="section-bar__back" href={tier === 'vip' ? '/vip' : '/'}>
          <span aria-hidden="true">‹</span>
          <span className="sr-only">{t('section.back')}</span>
        </Link>
        <h1 className="section-bar__title">{title}</h1>
        {/* A full reload on purpose: it also re-checks the session (INV-15). */}
        <a className="section-bar__refresh" href={current}>
          {t('section.refresh')}
        </a>
      </header>
      <main className="section-main" id="main">
        {children}
      </main>
      <nav className="section-tabs" aria-label={t('section.tabs')}>
        <Link
          className="section-tabs__link"
          href={base}
          aria-current={view === 'today' ? 'page' : undefined}
        >
          {t('section.today')}
        </Link>
        <Link
          className="section-tabs__link"
          href={`${base}?view=old`}
          aria-current={view === 'old' ? 'page' : undefined}
        >
          {t('section.old')}
        </Link>
      </nav>
    </div>
  );
}
