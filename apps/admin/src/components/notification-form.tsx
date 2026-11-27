'use client';

import { createTranslator, doualaInputToIso, NOTIFICATION_AUDIENCES } from '@pronostics/shared';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { callAdmin } from '../app/actions.ts';
import { errorKey, type Messages } from '../i18n/messages.ts';

/**
 * Send a notification now or at a set time (Douala), to an audience (§8.3: super_admin, editor).
 * Title and text in both languages: each device gets its own (ADR-10).
 */
export function NotificationForm({ messages }: { messages: Messages }) {
  const t = createTranslator(messages);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [form, setForm] = useState({
    titleFr: '',
    titleEn: '',
    bodyFr: '',
    bodyEn: '',
    audience: 'all' as (typeof NOTIFICATION_AUDIENCES)[number],
    url: '/',
    when: '',
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => {
    setForm({ ...form, [key]: e.target.value });
  };

  const submit = () => {
    setFeedback(null);
    const scheduledAt = form.when ? doualaInputToIso(form.when) : null;
    startTransition(async () => {
      const res = await callAdmin('createNotification', {
        title: { fr: form.titleFr, en: form.titleEn },
        body: { fr: form.bodyFr, en: form.bodyEn },
        audience: form.audience,
        scheduledAt,
        url: form.url,
      });
      if (!res.ok && res.status === 401) {
        router.push('/login?error=expired');
        return;
      }
      setFeedback(
        res.ok
          ? { ok: true, text: t(scheduledAt ? 'notif.scheduled' : 'notif.queued') }
          : { ok: false, text: t(errorKey(res.code)) },
      );
      if (res.ok) {
        setForm({ ...form, titleFr: '', titleEn: '', bodyFr: '', bodyEn: '', when: '' });
        router.refresh();
      }
    });
  };

  return (
    <form
      className="panel stack"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <h2>{t('notif.new')}</h2>
      <div className="field">
        <label htmlFor="n-title-fr">{t('notif.titleFr')}</label>
        <input
          id="n-title-fr"
          required
          maxLength={80}
          value={form.titleFr}
          onChange={set('titleFr')}
        />
      </div>
      <div className="field">
        <label htmlFor="n-title-en">{t('notif.titleEn')}</label>
        <input
          id="n-title-en"
          required
          maxLength={80}
          value={form.titleEn}
          onChange={set('titleEn')}
        />
      </div>
      <div className="field">
        <label htmlFor="n-body-fr">{t('notif.bodyFr')}</label>
        <textarea
          id="n-body-fr"
          required
          maxLength={240}
          value={form.bodyFr}
          onChange={set('bodyFr')}
        />
      </div>
      <div className="field">
        <label htmlFor="n-body-en">{t('notif.bodyEn')}</label>
        <textarea
          id="n-body-en"
          required
          maxLength={240}
          value={form.bodyEn}
          onChange={set('bodyEn')}
        />
      </div>
      <div className="field">
        <label htmlFor="n-audience">{t('notif.audience')}</label>
        <select id="n-audience" value={form.audience} onChange={set('audience')}>
          {NOTIFICATION_AUDIENCES.map((a) => (
            <option key={a} value={a}>
              {t(`notif.audience.${a}`)}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="n-url">{t('notif.url')}</label>
        <input
          id="n-url"
          required
          pattern="/[A-Za-z0-9/_?=&.\-]*"
          value={form.url}
          onChange={set('url')}
        />
      </div>
      <div className="field">
        <label htmlFor="n-when">{t('notif.when')}</label>
        <input id="n-when" type="datetime-local" value={form.when} onChange={set('when')} />
      </div>
      <div className="row">
        <button type="submit" className="button" disabled={pending}>
          {t(form.when ? 'notif.schedule' : 'notif.sendNow')}
        </button>
      </div>
      {feedback ? (
        <p className={feedback.ok ? 'notice' : 'alert'} role={feedback.ok ? 'status' : 'alert'}>
          {feedback.text}
        </p>
      ) : null}
    </form>
  );
}
