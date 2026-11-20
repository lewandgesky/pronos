import { notFound } from 'next/navigation';
import { AdminShell } from '../../../../components/admin-shell.tsx';
import { TipEditor } from '../../../../components/tip-editor.tsx';
import { ADMIN_MESSAGES } from '../../../../i18n/messages.ts';
import { getTranslator } from '../../../../i18n/server.ts';
import { defaultLocal, editInitial } from '../../../../lib/defaults.ts';
import { loadAdmin } from '../../../../server/load.ts';

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}

const TWO_HOURS = 2 * 60 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

/** Only drafts and scheduled tips are editable (INV-06); published tips go back to the list. */
export default async function EditTipPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { error } = await searchParams;
  const { locale, t } = await getTranslator();
  const [tips, sections] = await Promise.all([
    loadAdmin('listTips', {}),
    loadAdmin('listSections', {}),
  ]);
  if (!tips || !sections) {
    return (
      <AdminShell t={t}>
        <p className="alert">{t('error.forbidden')}</p>
      </AdminShell>
    );
  }
  const tip = tips.tips.find((candidate) => candidate.id === id);
  if (!tip) notFound();
  if (tip.status !== 'draft' && tip.status !== 'scheduled') {
    return (
      <AdminShell t={t}>
        <p className="alert">{t('error.not_editable')}</p>
      </AdminShell>
    );
  }
  const now = Date.now();
  return (
    <AdminShell t={t}>
      <h1 className="page-title">{t('editor.editTitle')}</h1>
      <TipEditor
        initial={editInitial(tip)}
        sections={sections.sections}
        locale={locale}
        messages={ADMIN_MESSAGES[locale]}
        defaultKickoff={defaultLocal(now, TWO_HOURS)}
        defaultPublishAt={defaultLocal(now, ONE_HOUR)}
        initialError={error ?? null}
      />
    </AdminShell>
  );
}
