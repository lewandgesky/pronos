'use client';

import {
  createTranslator,
  formatKickoff,
  meOutputSchema,
  type Locale,
  type MeOutput,
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
} from '@pronostics/shared';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { Messages } from '../i18n/messages.ts';

/** Settings (§2): my subscription (expiry) and my devices (revoke), from GET /api/me. */
export function SubscriptionPanel({ locale, messages }: { locale: Locale; messages: Messages }) {
  const t = createTranslator(messages);
  const [me, setMe] = useState<MeOutput | null | 'loading'>('loading');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/me', { cache: 'no-store' });
      const parsed = meOutputSchema.safeParse(res.ok ? await res.json() : null);
      setMe(parsed.success ? parsed.data : null);
    } catch {
      setMe(null);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = async (id: string) => {
    setBusy(true);
    try {
      await fetch(`/api/me/devices/${encodeURIComponent(id)}/revoke`, {
        method: 'POST',
        headers: { [CSRF_HEADER]: CSRF_HEADER_VALUE },
      });
    } finally {
      setBusy(false);
      await load();
    }
  };

  if (me === 'loading') return null;

  return (
    <section className="panel stack" aria-labelledby="subscription-title">
      <h2 id="subscription-title">{t('settings.subscription')}</h2>
      {me ? (
        <>
          {me.expiresAt ? (
            <p>
              <strong>
                {me.active
                  ? t('settings.activeUntil', { date: formatKickoff(me.expiresAt, locale) })
                  : t('settings.expiredOn', { date: formatKickoff(me.expiresAt, locale) })}
              </strong>
            </p>
          ) : null}
          {me.plan ? <p>{t('settings.plan', { plan: t(`package.${me.plan}`) })}</p> : null}
          {!me.active ? (
            <Link className="button" href="/package">
              {t('settings.renew')}
            </Link>
          ) : null}
          <h3>{t('settings.devices', { count: me.devices.length })}</h3>
          <ul className="stack list-bare">
            {me.devices.map((device) => (
              <li key={device.id} className="tip__pick">
                <span>
                  {device.label ?? '—'}
                  {device.current ? <strong> · {t('settings.thisDevice')}</strong> : null}
                  <br />
                  <span className="tip__meta">
                    {t('settings.lastSeen', { date: formatKickoff(device.lastSeenAt, locale) })}
                  </span>
                </span>
                <button
                  type="button"
                  className="button button--ghost"
                  disabled={busy}
                  onClick={() => void revoke(device.id)}
                >
                  {t('settings.revoke')}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <p>{t('settings.noSubscription')}</p>
          <Link href="/recover">{t('settings.recover')}</Link>
        </>
      )}
    </section>
  );
}
