import { TRACK_RECORD_SLUG } from '@pronostics/shared';
import { Icon, TipCard } from '@pronostics/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AppShell } from '../../../components/app-shell.tsx';
import { PaywallPreview } from '../../../components/paywall-preview.tsx';
import { TrackRecordView } from '../../../components/track-record-view.tsx';
import { getTranslator } from '../../../i18n/server.ts';
import { getContentRepository } from '../../../server/content/index.ts';
import { getSectionContent } from '../../../server/content/service.ts';
import { getViewer } from '../../../server/session/index.ts';

interface Props {
  params: Promise<{ slug: string }>;
}

async function load(slug: string) {
  const { locale, t } = await getTranslator();
  const viewer = await getViewer();
  const content = await getSectionContent(getContentRepository(), slug, locale, viewer);
  return { locale, t, content, viewer };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { content } = await load((await params).slug);
  return content.kind === 'not_found' ? {} : { title: content.section.title };
}

/** One section: tip list (free), paywall (VIP without access) or static page (§2). */
export default async function SectionPage({ params }: Props) {
  const { locale, t, content, viewer } = await load((await params).slug);
  if (content.kind === 'not_found') notFound();
  const watermark = content.section.tier === 'vip' ? viewer.watermark : undefined;
  const sessionEnded = viewer.status === 'revoked' || viewer.status === 'unknown';

  const { section } = content;
  return (
    <AppShell t={t} active={section.tier}>
      <h1 className="page-title">{section.title}</h1>

      {content.kind === 'page' && section.slug === TRACK_RECORD_SLUG ? (
        <TrackRecordView
          record={await getContentRepository().getTrackRecord()}
          titles={
            new Map(
              (await getContentRepository().listActiveSections()).map((s) => [
                s.slug,
                s.title[locale],
              ]),
            )
          }
          t={t}
          locale={locale}
        />
      ) : null}

      {content.kind === 'page' && section.slug !== TRACK_RECORD_SLUG ? (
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
            <p>
              {viewer.status === 'banned'
                ? t('paywall.banned')
                : sessionEnded
                  ? t('paywall.sessionEnded')
                  : viewer.status === 'expired'
                    ? t('paywall.expired')
                    : t('paywall.body')}
            </p>
            <Link className="button" href="/package">
              {t('paywall.cta')}
            </Link>
            <Link href="/recover">{t('paywall.recover')}</Link>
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
              <TipCard
                key={tip.id}
                tip={tip}
                t={t}
                locale={locale}
                {...(watermark ? { watermark } : {})}
              />
            ))}
          </div>
        )
      ) : null}
    </AppShell>
  );
}
