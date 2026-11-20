import { AdminShell } from '../../../components/admin-shell.tsx';
import { TipEditor } from '../../../components/tip-editor.tsx';
import { ADMIN_MESSAGES } from '../../../i18n/messages.ts';
import { getTranslator } from '../../../i18n/server.ts';
import { defaultLocal, newTipInitial } from '../../../lib/defaults.ts';
import { loadAdmin } from '../../../server/load.ts';

const TWO_HOURS = 2 * 60 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

export default async function NewTipPage() {
  const { locale, t } = await getTranslator();
  const res = await loadAdmin('listSections', {});
  if (!res) {
    return (
      <AdminShell t={t}>
        <p className="alert">{t('error.forbidden')}</p>
      </AdminShell>
    );
  }
  const now = Date.now();
  const kickoff = defaultLocal(now, TWO_HOURS);
  return (
    <AdminShell t={t}>
      <h1 className="page-title">{t('editor.newTitle')}</h1>
      <TipEditor
        initial={newTipInitial(res.sections[0]?.slug ?? '', kickoff)}
        sections={res.sections}
        locale={locale}
        messages={ADMIN_MESSAGES[locale]}
        defaultKickoff={kickoff}
        defaultPublishAt={defaultLocal(now, ONE_HOUR)}
      />
    </AdminShell>
  );
}
