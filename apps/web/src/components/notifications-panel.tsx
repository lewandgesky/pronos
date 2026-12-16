'use client';

import { createTranslator, CSRF_HEADER, CSRF_HEADER_VALUE } from '@pronostics/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { Messages } from '../i18n/messages.ts';

type State = 'loading' | 'off' | 'on' | 'denied' | 'unsupported' | 'ios-install' | 'busy' | 'error';

function platform(): 'android' | 'ios' | 'desktop' | 'other' {
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) {
    return 'ios';
  }
  return /windows|macintosh|linux/i.test(ua) ? 'desktop' : 'other';
}

/** iOS only delivers Web Push to an installed PWA (iOS 16.4+, §11). */
function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/**
 * Settings > Notifications (M7): opt-in to Web Push on this device. Needs a device session (the
 * subscription is tied to it) and, on iPhone, the app installed on the home screen.
 */
export function NotificationsPanel({
  publicKey,
  hasSession,
  messages,
}: {
  publicKey: string | null;
  hasSession: boolean;
  messages: Messages;
}) {
  const t = createTranslator(messages);
  const [state, setState] = useState<State>('loading');

  useEffect(() => {
    void (async () => {
      if (
        !('serviceWorker' in navigator) ||
        !('PushManager' in window) ||
        !('Notification' in window)
      ) {
        setState(platform() === 'ios' && !isStandalone() ? 'ios-install' : 'unsupported');
        return;
      }
      if (platform() === 'ios' && !isStandalone()) {
        setState('ios-install');
        return;
      }
      if (Notification.permission === 'denied') {
        setState('denied');
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      setState((await registration.pushManager.getSubscription()) ? 'on' : 'off');
    })();
  }, []);

  const enable = async () => {
    if (!publicKey) return;
    setState('busy');
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'denied' : 'off');
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(publicKey),
      });
      const res = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json', [CSRF_HEADER]: CSRF_HEADER_VALUE },
        body: JSON.stringify({ subscription: subscription.toJSON(), platform: platform() }),
      });
      if (!res.ok) {
        await subscription.unsubscribe();
        setState('error');
        return;
      }
      setState('on');
    } catch {
      setState('error');
    }
  };

  const disable = async () => {
    setState('busy');
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await fetch('/api/push/unsubscribe', {
          method: 'POST',
          headers: { 'content-type': 'application/json', [CSRF_HEADER]: CSRF_HEADER_VALUE },
          body: JSON.stringify({ endpoint: subscription.endpoint }),
        });
        await subscription.unsubscribe();
      }
      setState('off');
    } catch {
      setState('error');
    }
  };

  let content;
  if (!publicKey) content = <p>{t('push.unavailable')}</p>;
  else if (!hasSession)
    content = (
      <p>
        {t('push.sessionRequired')} <Link href="/package">{t('push.seeOffers')}</Link>
      </p>
    );
  else if (state === 'ios-install')
    content = (
      <ol className="install-steps">
        <li>{t('push.ios.step1')}</li>
        <li>{t('push.ios.step2')}</li>
        <li>{t('push.ios.step3')}</li>
      </ol>
    );
  else if (state === 'unsupported') content = <p>{t('push.unsupported')}</p>;
  else if (state === 'denied') content = <p>{t('push.denied')}</p>;
  else
    content = (
      <div className="stack">
        <p>{t(state === 'on' ? 'push.on' : 'push.explain')}</p>
        {state === 'on' ? (
          <button type="button" className="button button--ghost" onClick={() => void disable()}>
            {t('push.disable')}
          </button>
        ) : (
          <button
            type="button"
            className="button"
            disabled={state === 'loading' || state === 'busy'}
            onClick={() => void enable()}
          >
            {t('push.enable')}
          </button>
        )}
        {state === 'error' ? (
          <p className="alert" role="alert">
            {t('push.error')}
          </p>
        ) : null}
      </div>
    );

  return (
    <section className="panel" aria-labelledby="push-title">
      <h2 id="push-title">{t('push.title')}</h2>
      {content}
    </section>
  );
}
