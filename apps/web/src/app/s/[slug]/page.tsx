import { groupTipsByDay, parseTipView, TRACK_RECORD_SLUG } from '@pronostics/shared';
import { Icon, TipCard } from '@pronostics/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AppShell } from '../../../components/app-shell.tsx';
import { PaywallPreview } from '../../../components/paywall-preview.tsx';
import { PrivacyPolicy } from '../../../components/privacy-policy.tsx';
import { SectionShell } from '../../../components/section-shell.tsx';
import { TrackRecordView } from '../../../components/track-record-view.tsx';
import { getTranslator } from '../../../i18n/server.ts';
import { getContentRepository } from '../../../server/content/index.ts';
import { getSectionContent } from '../../../server/content/service.ts';
import { getWebEnv } from '../../../server/env.ts';
import { getViewer } from '../../../server/session/index.ts';

const PRIVACY_SLUG = 'privacy-policy';

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ view?: string }>;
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

/**
 * One section: tips by day with Today / Old tabs (reference capture), paywall (VIP without
 * access) or static page (§2).
 */
export default async function SectionPage({ params, searchParams }: Props) {
  const { locale, t, content, viewer } = await load((await params).slug);
  if (content.kind === 'not_found') notFound();
  const { section } = content;

  if (content.kind === 'tips') {
    const view = parseTipView((await searchParams).view);
    const watermark = section.tier === 'vip' ? viewer.watermark : undefined;
    const days = groupTipsByDay(content.tips, view, Date.now());
    return (
      <SectionShell t={t} slug={section.slug} title={section.title} tier={section.tier} view={view}>
        {days.length === 0 ? (
          <div className="panel">
            <p>{t(view === 'old' ? 'tips.emptyOld' : 'tips.empty')}</p>
          </div>
        ) : null}
        {days.map((day) => (
          <section key={day.day} className="stack" aria-label={day.label}>
            <h2 className={section.tier === 'vip' ? 'day-bar' : 'day-bar day-bar--free'}>
              {day.label} {section.title}
            </h2>
            {day.tips.map((tip) => (
              <TipCard
                key={tip.id}
                tip={tip}
                t={t}
                locale={locale}
                {...(watermark ? { watermark } : {})}
              />
            ))}
          </section>
        ))}
      </SectionShell>
    );
  }

  const sessionEnded = viewer.status === 'revoked' || viewer.status === 'unknown';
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

      {content.kind === 'page' && section.slug === PRIVACY_SLUG ? (
        <PrivacyPolicy
          locale={locale}
          publisher={getWebEnv().LEGAL_PUBLISHER}
          contact={getWebEnv().LEGAL_CONTACT}
        />
      ) : null}

      {content.kind === 'page' &&
      section.slug !== TRACK_RECORD_SLUG &&
      section.slug !== PRIVACY_SLUG ? (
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
    </AppShell>
  );
}
