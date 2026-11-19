import { Icon } from '@pronostics/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AppShell } from '../../../components/app-shell.tsx';
import { PaywallPreview } from '../../../components/paywall-preview.tsx';
import { TipCard } from '../../../components/tip-card.tsx';
import { getTranslator } from '../../../i18n/server.ts';
import { getContentRepository } from '../../../server/content/index.ts';
import { getSectionContent } from '../../../server/content/service.ts';

interface Props {
  params: Promise<{ slug: string }>;
}

async function load(slug: string) {
  const { locale, t } = await getTranslator();
  const content = await getSectionContent(getContentRepository(), slug, locale);
  return { locale, t, content };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { content } = await load((await params).slug);
  return content.kind === 'not_found' ? {} : { title: content.section.title };
}

/** One section: tip list (free), paywall (VIP without access) or static page (§2). */
export default async function SectionPage({ params }: Props) {
  const { locale, t, content } = await load((await params).slug);
  if (content.kind === 'not_found') notFound();

  const { section } = content;
  return (
    <AppShell t={t} active={section.tier}>
      <h1 className="page-title">{section.title}</h1>

      {content.kind === 'page' ? (
        <div className="panel">
          <p>{t('legal.pending')}</p>
        </div>
      ) : null}

      {content.kind === 'locked' ? (
        <section className="paywall panel" aria-labelledby="paywall-title">
          <PaywallPreview />
          <div className="paywall__overlay">
            <Icon name="lock" />
            <h2 id="paywall-title">{t('paywall.title')}</h2>
            <p>{t('paywall.body')}</p>
            <Link className="button" href="/package">
              {t('paywall.cta')}
            </Link>
            <span className="sr-only">{t('paywall.preview')}</span>
          </div>
        </section>
      ) : null}

      {content.kind === 'tips' ? (
        content.tips.length === 0 ? (
          <div className="panel">
            <p>{t('tips.empty')}</p>
          </div>
        ) : (
          <div className="stack">
            {content.tips.map((tip) => (
              <TipCard key={tip.id} tip={tip} t={t} locale={locale} />
            ))}
          </div>
        )
      ) : null}
    </AppShell>
  );
}
