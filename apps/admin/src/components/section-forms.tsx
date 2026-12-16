'use client';

import type { AdminSectionDetail, SectionWrite } from '@pronostics/shared';
import { Icon, ICON_NAMES } from '@pronostics/ui';
import { useState } from 'react';
import type { Messages } from '../i18n/messages.ts';
import { useAdminCall } from './referral-forms.tsx';

/** "Buteurs VIP" -> "buteurs-vip": suggested slug while creating (can be edited before saving). */
export function slugify(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

interface FormState {
  tier: 'free' | 'vip';
  titleFr: string;
  titleEn: string;
  icon: string;
  sortOrder: string;
  minTotalOdds: string;
  active: boolean;
}

function stateFrom(s: AdminSectionDetail | null, defaultTier: 'free' | 'vip'): FormState {
  return {
    tier: s?.tier ?? defaultTier,
    titleFr: s?.titleFr ?? '',
    titleEn: s?.titleEn ?? '',
    icon: s?.icon ?? 'star',
    sortOrder: String(s?.sortOrder ?? 100),
    minTotalOdds: s?.minTotalOdds == null ? '' : String(s.minTotalOdds),
    active: s?.active ?? true,
  };
}

function toWrite(f: FormState): SectionWrite {
  return {
    tier: f.tier,
    titleFr: f.titleFr,
    titleEn: f.titleEn,
    icon: f.icon,
    sortOrder: Number(f.sortOrder),
    minTotalOdds: f.minTotalOdds.trim() === '' ? null : Number(f.minTotalOdds),
    active: f.active,
  };
}

/**
 * Create (section = null) or edit a hub section. The slug is fixed once created; the tier is
 * locked when the section already has tips (a VIP tip never becomes free); built-in pages stay free.
 */
export function SectionForm({
  section,
  messages,
  defaultTier = 'vip',
}: {
  section: AdminSectionDetail | null;
  messages: Messages;
  defaultTier?: 'free' | 'vip';
}) {
  const { t, pending, run, message } = useAdminCall(messages);
  const [form, setForm] = useState<FormState>(stateFrom(section, defaultTier));
  const [slug, setSlug] = useState(section?.slug ?? '');
  const [slugEdited, setSlugEdited] = useState(false);
  const id = section ? `edit-${section.slug}` : 'new-section';
  const isPage = section?.kind === 'page';
  const tierLocked = isPage || (section !== null && section.tipCount > 0);
  const set = (patch: Partial<FormState>) => {
    setForm((f) => ({ ...f, ...patch }));
  };

  return (
    <form
      className={section ? 'stack' : 'panel stack'}
      onSubmit={(e) => {
        e.preventDefault();
        if (section) {
          run('updateSection', { slug: section.slug, ...toWrite(form) });
        } else {
          run('createSection', { slug, ...toWrite(form) }, () => {
            setForm(stateFrom(null, form.tier));
            setSlug('');
            setSlugEdited(false);
          });
        }
      }}
    >
      {section ? null : <h2>{t('sections.new')}</h2>}
      <div className="field">
        <label htmlFor={`${id}-fr`}>{t('sections.titleFr')}</label>
        <input
          id={`${id}-fr`}
          required
          maxLength={40}
          value={form.titleFr}
          onChange={(e) => {
            set({ titleFr: e.target.value });
            if (!section && !slugEdited) setSlug(slugify(e.target.value));
          }}
        />
      </div>
      <div className="field">
        <label htmlFor={`${id}-en`}>{t('sections.titleEn')}</label>
        <input
          id={`${id}-en`}
          required
          maxLength={40}
          value={form.titleEn}
          onChange={(e) => {
            set({ titleEn: e.target.value });
          }}
        />
      </div>
      {section ? null : (
        <div className="field">
          <label htmlFor={`${id}-slug`}>{t('sections.slug')}</label>
          <input
            id={`${id}-slug`}
            required
            maxLength={64}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            aria-describedby={`${id}-slug-help`}
            value={slug}
            onChange={(e) => {
              setSlug(e.target.value.toLowerCase());
              setSlugEdited(true);
            }}
          />
          <p className="muted" id={`${id}-slug-help`}>
            {t('sections.slug.help')}
          </p>
        </div>
      )}
      <div className="field">
        <label htmlFor={`${id}-tier`}>{t('sections.tier')}</label>
        <select
          id={`${id}-tier`}
          value={form.tier}
          disabled={tierLocked}
          aria-describedby={tierLocked ? `${id}-tier-help` : undefined}
          onChange={(e) => {
            set({ tier: e.target.value === 'free' ? 'free' : 'vip' });
          }}
        >
          <option value="free">{t('sections.tier.free')}</option>
          <option value="vip">{t('sections.tier.vip')}</option>
        </select>
        {tierLocked ? (
          <p className="muted" id={`${id}-tier-help`}>
            {t(isPage ? 'sections.tier.page' : 'sections.tier.locked')}
          </p>
        ) : null}
      </div>
      <div className="field">
        <label htmlFor={`${id}-icon`}>{t('sections.icon')}</label>
        <div className="row">
          <span className={`section-icon section-icon--${isPage ? 'page' : form.tier}`}>
            <Icon name={form.icon} />
          </span>
          <select
            id={`${id}-icon`}
            value={form.icon}
            onChange={(e) => {
              set({ icon: e.target.value });
            }}
          >
            {ICON_NAMES.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor={`${id}-order`}>{t('sections.sortOrder')}</label>
        <input
          id={`${id}-order`}
          type="number"
          step="1"
          required
          aria-describedby={`${id}-order-help`}
          value={form.sortOrder}
          onChange={(e) => {
            set({ sortOrder: e.target.value });
          }}
        />
        <p className="muted" id={`${id}-order-help`}>
          {t('sections.sortOrder.help')}
        </p>
      </div>
      {isPage ? null : (
        <div className="field">
          <label htmlFor={`${id}-odds`}>{t('sections.minOdds')}</label>
          <input
            id={`${id}-odds`}
            type="number"
            step="0.01"
            min="1.01"
            inputMode="decimal"
            value={form.minTotalOdds}
            onChange={(e) => {
              set({ minTotalOdds: e.target.value });
            }}
          />
        </div>
      )}
      <label className="check">
        <input
          type="checkbox"
          checked={form.active}
          onChange={(e) => {
            set({ active: e.target.checked });
          }}
        />
        {t('sections.visible')}
      </label>
      <div className="row">
        <button type="submit" className="button" disabled={pending}>
          {t(section ? 'sections.save' : 'sections.create')}
        </button>
      </div>
      {message}
    </form>
  );
}

/** Deletes a section without tips. One with tips (or a built-in page) can only be hidden. */
export function DeleteSectionButton({
  section,
  messages,
}: {
  section: AdminSectionDetail;
  messages: Messages;
}) {
  const { t, pending, run, message } = useAdminCall(messages);
  if (section.kind === 'page') return <p className="muted">{t('sections.delete.page')}</p>;
  if (section.tipCount > 0) return <p className="muted">{t('sections.delete.hasTips')}</p>;
  return (
    <div className="stack">
      <div className="row">
        <button
          type="button"
          className="button button--danger"
          disabled={pending}
          onClick={() => {
            if (window.confirm(t('sections.delete.confirm', { title: section.titleFr }))) {
              run('deleteSection', { slug: section.slug });
            }
          }}
        >
          {t('action.delete')}
        </button>
      </div>
      {message}
    </div>
  );
}
