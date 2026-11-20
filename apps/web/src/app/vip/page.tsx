import type { Metadata } from 'next';
import { AppShell } from '../../components/app-shell.tsx';
import { SectionList } from '../../components/section-list.tsx';
import { getTranslator } from '../../i18n/server.ts';
import { getContentRepository } from '../../server/content/index.ts';
import { listSections } from '../../server/content/service.ts';
import { getViewer } from '../../server/session/index.ts';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslator();
  return { title: t('hub.vip.heading') };
}

/** VIP hub: same cards, read from the database. Opening a locked card shows the paywall. */
export default async function VipHubPage() {
  const { locale, t } = await getTranslator();
  const sections = (await listSections(getContentRepository(), locale, await getViewer())).filter(
    (s) => s.tier === 'vip',
  );
  return (
    <AppShell t={t} active="vip">
      <h1 className="sr-only">{t('hub.vip.heading')}</h1>
      <SectionList sections={sections} t={t} />
    </AppShell>
  );
}
