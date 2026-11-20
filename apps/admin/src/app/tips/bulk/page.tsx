import { AdminShell } from '../../../components/admin-shell.tsx';
import { BulkForm } from '../../../components/bulk-form.tsx';
import { ADMIN_MESSAGES } from '../../../i18n/messages.ts';
import { getTranslator } from '../../../i18n/server.ts';
import { loadAdmin } from '../../../server/load.ts';

export default async function BulkPage() {
  const { locale, t } = await getTranslator();
  // Same guard as the bulk action itself: only roles allowed on tips see the form.
  const allowed = await loadAdmin('listSections', {});
  return (
    <AdminShell t={t}>
      <h1 className="page-title">{t('bulk.title')}</h1>
      {allowed ? (
        <BulkForm messages={ADMIN_MESSAGES[locale]} />
      ) : (
        <p className="alert">{t('error.forbidden')}</p>
      )}
    </AdminShell>
  );
}
