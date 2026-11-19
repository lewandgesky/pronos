import { AppShell } from '../components/app-shell.tsx';
import { SectionList } from '../components/section-list.tsx';
import { getTranslator } from '../i18n/server.ts';
import { getContentRepository } from '../server/content/index.ts';
import { listSections } from '../server/content/service.ts';

/** Free hub: cards read from the `sections` table (ADR-09), never hard-coded. */
export default async function FreeHubPage() {
  const { locale, t } = await getTranslator();
  const sections = (await listSections(getContentRepository(), locale)).filter(
    (s) => s.tier === 'free',
  );
  return (
    <AppShell t={t} active="free">
      <h1 className="sr-only">{t('hub.free.heading')}</h1>
      <SectionList sections={sections} t={t} />
    </AppShell>
  );
}
