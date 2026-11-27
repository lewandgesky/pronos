'use client';

import { createTranslator, type ResultStatus } from '@pronostics/shared';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { callAdmin } from '../app/actions.ts';
import { errorKey, type Messages } from '../i18n/messages.ts';

const RESULTS = ['won', 'lost', 'void'] as const;

/**
 * Settle one match: score (optional) then Won, Lost or Void. A match already settled asks for a
 * reason first (correction, audited). The database re-checks kickoff, state and reason (§7.5).
 */
export function SettleLegForm({
  id,
  position,
  current,
  currentScore,
  messages,
}: {
  id: string;
  position: number;
  current: ResultStatus;
  currentScore: string | null;
  messages: Messages;
}) {
  const t = createTranslator(messages);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [score, setScore] = useState(currentScore ?? '');
  const [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const correction = current !== 'pending';
  const prefix = `settle-${id}-${String(position)}`;

  const settle = (result: (typeof RESULTS)[number]) => {
    setFeedback(null);
    startTransition(async () => {
      const res = await callAdmin('settleLeg', {
        id,
        position,
        result,
        finalScore: score.trim() === '' ? null : score.trim(),
        reason: correction ? reason.trim() || null : null,
      });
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
      <div className="row">
        <div className="field">
          <label htmlFor={`${prefix}-score`}>{t('settle.score')}</label>
          <input
            id={`${prefix}-score`}
            inputMode="numeric"
            placeholder="2-1"
            pattern="\d{1,3}-\d{1,3}"
            value={score}
            onChange={(e) => {
              setScore(e.target.value);
            }}
          />
        </div>
        {correction ? (
          <div className="field">
            <label htmlFor={`${prefix}-reason`}>{t('settle.reason')}</label>
            <input
              id={`${prefix}-reason`}
              minLength={3}
              maxLength={300}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
              }}
            />
          </div>
        ) : null}
      </div>
      <div className="row">
        {RESULTS.map((result) => (
          <button
            key={result}
            type="button"
            className={result === 'lost' ? 'button button--danger' : 'button'}
            disabled={pending || (correction && reason.trim().length < 3)}
            onClick={() => {
              settle(result);
            }}
          >
            {t(`settle.${result}`)}
          </button>
        ))}
      </div>
      {feedback ? (
        <p className={feedback.ok ? 'muted' : 'alert'} role={feedback.ok ? 'status' : 'alert'}>
          {feedback.text}
        </p>
      ) : null}
    </div>
  );
}
