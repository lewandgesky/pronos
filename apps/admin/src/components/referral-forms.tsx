'use client';

import { createTranslator, type AdminReferralCode, type ReferralRates } from '@pronostics/shared';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { callAdmin } from '../app/actions.ts';
import { errorKey, type MessageKey, type Messages } from '../i18n/messages.ts';

type Kind = ReferralRates['kind'];

/** Calls one admin action, shows the result and refreshes the page on success. */
export function useAdminCall(messages: Messages) {
  const t = createTranslator(messages);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (name: string, input: unknown, onOk?: () => void) => {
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
      if (res.ok) {
        onOk?.();
        router.refresh();
      }
    });
  };
  const message = feedback ? (
    <p className={feedback.ok ? 'muted' : 'alert'} role={feedback.ok ? 'status' : 'alert'}>
      {feedback.text}
    </p>
  ) : null;
  return { t, pending, run, message };
}

const toNumber = (value: string) => (value.trim() === '' ? Number.NaN : Number(value));

/** Rate fields of a code, by kind. Values stay strings while typing; numbers are sent. */
interface RateState {
  firstPct: string;
  renewalPct: string;
  firstFlatWeeklyXaf: string;
  firstFlatMonthlyXaf: string;
  renewalFlatWeeklyXaf: string;
}

function ratesFrom(kind: Kind, s: RateState): ReferralRates {
  return kind === 'creator'
    ? { kind, firstPct: toNumber(s.firstPct), renewalPct: toNumber(s.renewalPct) }
    : {
        kind,
        firstFlatWeeklyXaf: toNumber(s.firstFlatWeeklyXaf),
        firstFlatMonthlyXaf: toNumber(s.firstFlatMonthlyXaf),
        renewalFlatWeeklyXaf: toNumber(s.renewalFlatWeeklyXaf),
      };
}

function stateFrom(rates: ReferralRates | null): RateState {
  return {
    firstPct: rates?.kind === 'creator' ? String(rates.firstPct) : '',
    renewalPct: rates?.kind === 'creator' ? String(rates.renewalPct) : '',
    firstFlatWeeklyXaf: rates?.kind === 'ambassador' ? String(rates.firstFlatWeeklyXaf) : '',
    firstFlatMonthlyXaf: rates?.kind === 'ambassador' ? String(rates.firstFlatMonthlyXaf) : '',
    renewalFlatWeeklyXaf: rates?.kind === 'ambassador' ? String(rates.renewalFlatWeeklyXaf) : '',
  };
}

function RateFields({
  kind,
  value,
  onChange,
  t,
  idPrefix,
}: {
  kind: Kind;
  value: RateState;
  onChange: (next: RateState) => void;
  t: (key: MessageKey) => string;
  idPrefix: string;
}) {
  const fields: { key: keyof RateState; label: MessageKey; step: string }[] =
    kind === 'creator'
      ? [
          { key: 'firstPct', label: 'codes.firstPct', step: '0.01' },
          { key: 'renewalPct', label: 'codes.renewalPct', step: '0.01' },
        ]
      : [
          { key: 'firstFlatWeeklyXaf', label: 'codes.firstFlatWeekly', step: '1' },
          { key: 'firstFlatMonthlyXaf', label: 'codes.firstFlatMonthly', step: '1' },
          { key: 'renewalFlatWeeklyXaf', label: 'codes.renewalFlatWeekly', step: '1' },
        ];
  return (
    <>
      {fields.map(({ key, label, step }) => (
        <div className="field" key={key}>
          <label htmlFor={`${idPrefix}-${key}`}>{t(label)}</label>
          <input
            id={`${idPrefix}-${key}`}
            type="number"
            inputMode="decimal"
            min="0"
            step={step}
            required
            value={value[key]}
            onChange={(e) => {
              onChange({ ...value, [key]: e.target.value });
            }}
          />
        </div>
      ))}
    </>
  );
}

/** Creation of a referral code (§8.3, super_admin). Rates come from the form, never constants. */
export function CreateReferralCodeForm({ messages }: { messages: Messages }) {
  const { t, pending, run, message } = useAdminCall(messages);
  const [code, setCode] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [kind, setKind] = useState<Kind>('creator');
  const [rates, setRates] = useState<RateState>(stateFrom(null));
  const [capWeeks, setCapWeeks] = useState('');

  return (
    <form
      className="panel stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          'createReferralCode',
          {
            code,
            ownerName,
            ownerPhone: ownerPhone.trim() === '' ? null : ownerPhone,
            rates: ratesFrom(kind, rates),
            capWeeks: toNumber(capWeeks),
          },
          () => {
            setCode('');
            setOwnerName('');
            setOwnerPhone('');
            setRates(stateFrom(null));
            setCapWeeks('');
          },
        );
      }}
    >
      <h2>{t('codes.new')}</h2>
      <div className="field">
        <label htmlFor="new-code">{t('codes.code')}</label>
        <input
          id="new-code"
          required
          pattern="[A-Za-z0-9]{3,20}"
          autoCapitalize="characters"
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
          }}
        />
      </div>
      <div className="field">
        <label htmlFor="new-owner">{t('codes.ownerName')}</label>
        <input
          id="new-owner"
          required
          maxLength={80}
          value={ownerName}
          onChange={(e) => {
            setOwnerName(e.target.value);
          }}
        />
      </div>
      <div className="field">
        <label htmlFor="new-kind">{t('codes.kind')}</label>
        <select
          id="new-kind"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value === 'ambassador' ? 'ambassador' : 'creator');
          }}
        >
          <option value="creator">{t('codes.kind.creator')}</option>
          <option value="ambassador">{t('codes.kind.ambassador')}</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="new-phone">{t('codes.ownerPhone')}</label>
        <input
          id="new-phone"
          type="tel"
          inputMode="tel"
          autoComplete="off"
          required={kind === 'ambassador'}
          aria-describedby="new-phone-help"
          value={ownerPhone}
          onChange={(e) => {
            setOwnerPhone(e.target.value);
          }}
        />
        <p className="muted" id="new-phone-help">
          {t('codes.ownerPhone.help')}
        </p>
      </div>
      <RateFields kind={kind} value={rates} onChange={setRates} t={t} idPrefix="new" />
      <div className="field">
        <label htmlFor="new-cap">{t('codes.capWeeks')}</label>
        <input
          id="new-cap"
          type="number"
          min="1"
          step="1"
          required
          value={capWeeks}
          onChange={(e) => {
            setCapWeeks(e.target.value);
          }}
        />
      </div>
      <div className="row">
        <button type="submit" className="button" disabled={pending}>
          {t('codes.create')}
        </button>
      </div>
      {message}
    </form>
  );
}

/** Edit name, rates, cap and activation of an existing code. Kind and code never change. */
export function EditReferralCodeForm({
  code,
  messages,
}: {
  code: AdminReferralCode;
  messages: Messages;
}) {
  const { t, pending, run, message } = useAdminCall(messages);
  const [ownerName, setOwnerName] = useState(code.ownerName);
  const [rates, setRates] = useState<RateState>(stateFrom(code.rates));
  const [capWeeks, setCapWeeks] = useState(String(code.capWeeks));
  const [active, setActive] = useState(code.active);
  const prefix = `edit-${code.code}`;

  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run('updateReferralCode', {
          code: code.code,
          ownerName,
          rates: ratesFrom(code.rates.kind, rates),
          capWeeks: toNumber(capWeeks),
          active,
        });
      }}
    >
      <div className="field">
        <label htmlFor={`${prefix}-owner`}>{t('codes.ownerName')}</label>
        <input
          id={`${prefix}-owner`}
          required
          maxLength={80}
          value={ownerName}
          onChange={(e) => {
            setOwnerName(e.target.value);
          }}
        />
      </div>
      <RateFields
        kind={code.rates.kind}
        value={rates}
        onChange={setRates}
        t={t}
        idPrefix={prefix}
      />
      <div className="field">
        <label htmlFor={`${prefix}-cap`}>{t('codes.capWeeks')}</label>
        <input
          id={`${prefix}-cap`}
          type="number"
          min="1"
          step="1"
          required
          value={capWeeks}
          onChange={(e) => {
            setCapWeeks(e.target.value);
          }}
        />
      </div>
      <label className="row">
        <input
          type="checkbox"
          checked={active}
          onChange={(e) => {
            setActive(e.target.checked);
          }}
        />
        {t('codes.active')}
      </label>
      <div className="row">
        <button type="submit" className="button" disabled={pending}>
          {t('codes.save')}
        </button>
      </div>
      {message}
    </form>
  );
}

/** Creates the payout of every available commission of a code (one SQL transaction). */
export function CreatePayoutButton({
  code,
  label,
  messages,
}: {
  code: string;
  label: string;
  messages: Messages;
}) {
  const { pending, run, message } = useAdminCall(messages);
  return (
    <div className="stack">
      <button
        type="button"
        className="button"
        disabled={pending}
        onClick={() => {
          run('createPayout', { code });
        }}
      >
        {label}
      </button>
      {message}
    </div>
  );
}

export function MarkPayoutPaidForm({ id, messages }: { id: string; messages: Messages }) {
  const { t, pending, run, message } = useAdminCall(messages);
  const [providerRef, setProviderRef] = useState('');
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run('markPayoutPaid', {
          id,
          providerRef: providerRef.trim() === '' ? null : providerRef,
        });
      }}
    >
      <div className="field">
        <label htmlFor={`ref-${id}`}>{t('payouts.providerRef')}</label>
        <input
          id={`ref-${id}`}
          maxLength={100}
          value={providerRef}
          onChange={(e) => {
            setProviderRef(e.target.value);
          }}
        />
      </div>
      <div className="row">
        <button type="submit" className="button" disabled={pending}>
          {t('payouts.markPaid')}
        </button>
      </div>
      {message}
    </form>
  );
}
