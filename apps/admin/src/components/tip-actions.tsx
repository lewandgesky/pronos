'use client';

import { createTranslator, type TipStatus } from '@pronostics/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { callAdmin } from '../app/actions.ts';
import { errorKey, type Messages } from '../i18n/messages.ts';

interface Props {
  id: string;
  status: TipStatus;
  analysis: string | null;
  /** M7: "notify on publication" box (draft and scheduled tips only). */
  notifyOnPublish: boolean;
  messages: Messages;
}

/** Status-dependent actions on one tip (§7.5 transitions). The database re-checks everything. */
export function TipActions({ id, status, analysis, notifyOnPublish, messages }: Props) {
  const t = createTranslator(messages);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [reason, setReason] = useState('');
  const [newAnalysis, setNewAnalysis] = useState(analysis ?? '');

  const run = (name: string, input: unknown) => {
    setFeedback(null);
    startTransition(async () => {
      const res = await callAdmin(name, input);
      if (!res.ok && res.status === 401) {
        router.push('/login?error=expired');
        return;
      }
      setFeedback(
        res.ok ? { ok: true, text: t('action.done') } : { ok: false, text: t(errorKey(res.code)) },
      );
      if (res.ok) router.refresh();
    });
  };

  return (
    <div className="stack">
      {status === 'draft' || status === 'scheduled' ? (
        <label className="row">
          <input
            type="checkbox"
            checked={notifyOnPublish}
            disabled={pending}
            onChange={(e) => {
              run('setTipNotify', { id, notify: e.target.checked });
            }}
          />
          {t('action.notifyOnPublish')}
        </label>
      ) : null}
      <div className="row">
        {status === 'draft' || status === 'scheduled' ? (
          <Link className="button button--ghost" href={`/tips/${id}/edit`}>
            {t('action.edit')}
          </Link>
        ) : null}
        {status === 'draft' || status === 'scheduled' ? (
          <button
            type="button"
            className="button"
            disabled={pending}
            onClick={() => {
              run('publishTip', { id });
            }}
          >
            {t('action.publish')}
          </button>
        ) : null}
        {status === 'scheduled' ? (
          <button
            type="button"
            className="button button--ghost"
            disabled={pending}
            onClick={() => {
              run('unscheduleTip', { id });
            }}
          >
            {t('action.unschedule')}
          </button>
        ) : null}
        <button
          type="button"
          className="button button--ghost"
          disabled={pending}
          onClick={() => {
            run('duplicateTip', { id });
          }}
        >
          {t('action.duplicate')}
        </button>
        {status === 'draft' ? (
          <button
            type="button"
            className="button button--danger"
            disabled={pending}
            onClick={() => {
              if (window.confirm(t('action.confirmDelete'))) run('deleteDraftTip', { id });
            }}
          >
            {t('action.delete')}
          </button>
        ) : null}
      </div>

      {status === 'published' ? (
        <>
          <label className="field">
            {t('editor.analysis')}
            <textarea
              value={newAnalysis}
              onChange={(e) => {
                setNewAnalysis(e.target.value);
              }}
              maxLength={2000}
            />
          </label>
          <div className="row">
            <button
              type="button"
              className="button button--ghost"
              disabled={pending}
              onClick={() => {
                run('updateTipAnalysis', { id, analysis: newAnalysis.trim() || null });
              }}
            >
              {t('action.saveAnalysis')}
            </button>
          </div>
          <label className="field">
            {t('action.cancelReason')}
            <input
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
              }}
              maxLength={300}
            />
          </label>
          <div className="row">
            <button
              type="button"
              className="button button--danger"
              disabled={pending}
              onClick={() => {
                if (reason.trim().length < 3) {
                  setFeedback({ ok: false, text: t('error.reason_required') });
                  return;
                }
                run('cancelTip', { id, reason });
              }}
            >
              {t('action.cancel')}
            </button>
          </div>
        </>
      ) : null}

      {feedback ? (
        <p className={feedback.ok ? 'notice' : 'alert'} role={feedback.ok ? 'status' : 'alert'}>
          {feedback.text}
        </p>
      ) : null}
    </div>
  );
}
