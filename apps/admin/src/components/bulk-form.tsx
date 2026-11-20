'use client';

import { createTranslator } from '@pronostics/shared';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { callAdmin } from '../app/actions.ts';
import { errorKey, type Messages } from '../i18n/messages.ts';
import { parseBulk } from '../lib/bulk.ts';

/** Bulk entry: paste lines, check them, create drafts in one audited transaction. */
export function BulkForm({ messages }: { messages: Messages }) {
  const t = createTranslator(messages);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const result = parseBulk(text);
  const ready = result.errors.length === 0 && result.tips.length > 0;

  const create = () => {
    setError(null);
    startTransition(async () => {
      const res = await callAdmin('createTipsBulk', { tips: result.tips });
      if (!res.ok) {
        if (res.status === 401) router.push('/login?error=expired');
        setError(t(errorKey(res.code)));
        return;
      }
      router.push('/tips?status=draft');
    });
  };

  return (
    <div className="panel stack">
      <p className="muted">{t('bulk.help')}</p>
      <label className="field">
        {t('bulk.text')}
        <textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value);
          }}
          rows={8}
          spellCheck={false}
          placeholder={t('bulk.example')}
        />
      </label>
      {result.errors.length > 0 ? (
        <ul className="alert" role="alert">
          {result.errors.map((e) => (
            <li key={e.line}>{t('bulk.line', { line: e.line, message: t(e.code) })}</li>
          ))}
        </ul>
      ) : null}
      {ready ? <p className="notice">{t('bulk.ready', { count: result.tips.length })}</p> : null}
      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}
      <div className="row">
        <button type="button" className="button" disabled={!ready || pending} onClick={create}>
          {t('bulk.create', { count: result.tips.length })}
        </button>
      </div>
    </div>
  );
}
