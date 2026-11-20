'use client';

import {
  createTranslator,
  paymentStatusOutputSchema,
  type PaymentStatus,
} from '@pronostics/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { Messages } from '../i18n/messages.ts';

const POLL_EVERY_MS = 2_000;
const GIVE_UP_AFTER_MS = 3 * 60_000;

type View = PaymentStatus | 'unknown' | 'slow';

/** Polls GET /api/payments/{id}/status after the provider redirects back (§2 /pay/return). */
export function PaymentStatusView({
  orderId,
  messages,
}: {
  orderId: string | null;
  messages: Messages;
}) {
  const t = createTranslator(messages);
  const [view, setView] = useState<View>(orderId ? 'pending' : 'unknown');
  const [access, setAccess] = useState<'granted' | 'claimed' | null>(null);

  useEffect(() => {
    if (!orderId) return;
    const started = Date.now();
    let stopped = false;
    const poll = async () => {
      try {
        const res = await fetch(`/api/payments/${encodeURIComponent(orderId)}/status`, {
          cache: 'no-store',
        });
        if (res.status === 404 || res.status === 400) {
          setView('unknown');
          return;
        }
        const parsed = paymentStatusOutputSchema.safeParse(await res.json());
        if (parsed.success && parsed.data.status !== 'pending') {
          setView(parsed.data.status);
          setAccess(parsed.data.access ?? null);
          return;
        }
      } catch {
        // Network hiccup: keep polling.
      }
      if (stopped) return;
      if (Date.now() - started > GIVE_UP_AFTER_MS) {
        setView('slow');
        return;
      }
      setTimeout(() => void poll(), POLL_EVERY_MS);
    };
    void poll();
    return () => {
      stopped = true;
    };
  }, [orderId]);

  return (
    <div className="panel stack" role="status" aria-live="polite">
      {view === 'pending' ? (
        <>
          <p>
            <strong>{t('payReturn.pending')}</strong>
          </p>
          <p className="tip__meta">{t('payReturn.pendingHint')}</p>
        </>
      ) : null}
      {view === 'confirmed' ? (
        <>
          <p>
            <strong>{t('payReturn.confirmed')}</strong>
          </p>
          {access === 'granted' ? (
            <>
              <p>{t('payReturn.granted')}</p>
              <Link className="button" href="/vip">
                {t('payReturn.seeVip')}
              </Link>
            </>
          ) : (
            <>
              <p>{t('payReturn.claimed')}</p>
              <Link href="/recover">{t('settings.recover')}</Link>
            </>
          )}
        </>
      ) : null}
      {view === 'failed' || view === 'refunded' ? <p>{t('payReturn.failed')}</p> : null}
      {view === 'expired' ? <p>{t('payReturn.expired')}</p> : null}
      {view === 'unknown' ? <p>{t('payReturn.unknown')}</p> : null}
      {view === 'slow' ? <p>{t('payReturn.slow')}</p> : null}
      {view !== 'pending' && view !== 'confirmed' ? (
        <Link className="button" href="/package">
          {t('payReturn.retry')}
        </Link>
      ) : null}
    </div>
  );
}
