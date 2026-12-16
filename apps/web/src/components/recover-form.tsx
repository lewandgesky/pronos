'use client';

import {
  apiErrorSchema,
  createTranslator,
  recoverStartOutputSchema,
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
} from '@pronostics/shared';
import Link from 'next/link';
import { useState } from 'react';
import type { Messages } from '../i18n/messages.ts';

const KNOWN = ['invalid_code', 'invalid_phone', 'rate_limited', 'recovery_unavailable'] as const;
type Known = (typeof KNOWN)[number];

/** /recover (§2, O-05): number -> one-time code -> session cookie on this device. */
export function RecoverForm({ messages }: { messages: Messages }) {
  const t = createTranslator(messages);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const errorFrom = async (res: Response) => {
    const parsed = apiErrorSchema.safeParse(await res.json().catch(() => null));
    const code = parsed.success ? parsed.data.error.code : '';
    return KNOWN.includes(code as Known)
      ? t(`recover.error.${code as Known}`)
      : t('recover.error.generic');
  };

  const post = (url: string, body: unknown) =>
    fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', [CSRF_HEADER]: CSRF_HEADER_VALUE },
      body: JSON.stringify(body),
    });

  const start = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await post('/api/recover/start', { phone });
      if (res.ok) {
        const parsed = recoverStartOutputSchema.safeParse(await res.json());
        if (parsed.success) setChallengeId(parsed.data.challengeId);
        else setError(t('recover.error.generic'));
      } else {
        setError(await errorFrom(res));
      }
    } catch {
      setError(t('recover.error.generic'));
    }
    setBusy(false);
  };

  const verify = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    if (!challengeId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await post('/api/recover/verify', { challengeId, code });
      if (res.ok) setDone(true);
      else setError(await errorFrom(res));
    } catch {
      setError(t('recover.error.generic'));
    }
    setBusy(false);
  };

  if (done) {
    return (
      <div className="panel stack" role="status">
        <p>
          <strong>{t('recover.success')}</strong>
        </p>
        <Link className="button" href="/vip">
          {t('payReturn.seeVip')}
        </Link>
      </div>
    );
  }

  return (
    <div className="panel stack">
      {!challengeId ? (
        <form className="stack" onSubmit={(e) => void start(e)}>
          <p>{t('recover.intro')}</p>
          <label className="field">
            {t('package.phone')}
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              placeholder={t('package.phonePlaceholder')}
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
              }}
              required
              maxLength={30}
            />
          </label>
          <button type="submit" className="button" disabled={busy}>
            {t('recover.send')}
          </button>
        </form>
      ) : (
        <form className="stack" onSubmit={(e) => void verify(e)}>
          <p role="status">{t('recover.sent')}</p>
          <label className="field">
            {t('recover.code')}
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              value={code}
              onChange={(e) => {
                setCode(e.target.value.replace(/\D/g, ''));
              }}
              required
            />
          </label>
          <p className="tip__meta">{t('recover.codeHint')}</p>
          <button type="submit" className="button" disabled={busy}>
            {t('recover.verify')}
          </button>
        </form>
      )}
      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
