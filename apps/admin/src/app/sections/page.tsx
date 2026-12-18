import { Icon } from '@pronostics/ui';
import { AdminShell } from '../../components/admin-shell.tsx';
import { DeleteSectionButton, SectionForm } from '../../components/section-forms.tsx';
import { ADMIN_MESSAGES } from '../../i18n/messages.ts';
import { getTranslator } from '../../i18n/server.ts';
import { loadAdmin } from '../../server/load.ts';

/** §8.3 Sections (super_admin): the hub cards of the Free and VIP tabs. */
export default async function SectionsPage() {
  const { locale, t } = await getTranslator();
  const res = await loadAdmin('listAllSections', {});
  if (!res) {
    return (
      <AdminShell t={t}>
        <p className="alert">{t('error.forbidden')}</p>
      </AdminShell>
    );
  }
  const messages = ADMIN_MESSAGES[locale];
  const groups = [
    { tier: 'vip' as const, label: t('sections.group.vip') },
    { tier: 'free' as const, label: t('sections.group.free') },
  ];

  return (
    <AdminShell t={t}>
      <h1 className="page-title">{t('sections.title')}</h1>
      <p className="muted">{t('sections.intro')}</p>
      <SectionForm section={null} messages={messages} />
      {groups.map((group) => (
        <section key={group.tier} className="stack" aria-label={group.label}>
          <h2>{group.label}</h2>
          {res.sections
            .filter((s) => s.tier === group.tier)
            .map((s) => (
              <section key={s.slug} className="panel stack" aria-label={s.titleFr}>
                <div className="row">
                  <span
                    className={`section-icon section-icon--${s.kind === 'page' ? 'page' : s.tier}`}
                  >
                    <Icon name={s.icon} />
                  </span>
                  <strong>{locale === 'fr' ? s.titleFr : s.titleEn}</strong>
                  <span className={s.active ? 'badge badge--published' : 'badge badge--cancelled'}>
                    {t(s.active ? 'sections.shown' : 'sections.hidden')}
                  </span>
                </div>
                <p className="muted">
                  {t('sections.meta', {
                    slug: s.slug,
                    order: String(s.sortOrder),
                    tips: String(s.tipCount),
                  })}
                  {s.minTotalOdds === null
                    ? ''
                    : ` · ${t('sections.meta.odds', { odds: String(s.minTotalOdds) })}`}
                </p>
                <details>
                  <summary>{t('action.edit')}</summary>
                  <SectionForm section={s} messages={messages} />
                  <DeleteSectionButton section={s} messages={messages} />
                </details>
              </section>
            ))}
        </section>
      ))}
    </AdminShell>
  );
}
