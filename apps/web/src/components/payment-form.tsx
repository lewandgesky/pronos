'use client';

import {
  apiErrorSchema,
  createTranslator,
  formatXaf,
  type Locale,
  type PlanDto,
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
} from '@pronostics/shared';
import { useState } from 'react';
import type { Messages } from '../i18n/messages.ts';

const KNOWN_ERRORS = [
  'invalid_phone',
  'rate_limited',
  'provider_unavailable',
  'plan_unavailable',
  'payments_unavailable',
] as const;
type KnownError = (typeof KNOWN_ERRORS)[number];

/**
 * Offer choice + Mobile Money number + promo code, then Fapshi pushes the Mobile Money
 * prompt to the phone and we go to the waiting page (/pay/return), which polls the status.
 * The amount is never sent: the server reads it from `plans` (INV-05).
 */
export function PaymentForm({
  plans,
  locale,
  messages,
}: {
  plans: PlanDto[];
  locale: Locale;
  messages: Messages;
}) {
  const t = createTranslator(messages);
  const [plan, setPlan] = useState(plans.find((p) => p.code === 'monthly')?.code ?? plans[0]?.code);
  const [phone, setPhone] = useState('');
  const [promo, setPromo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selected = plans.find((p) => p.code === plan);

  const submit = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/payments', {
        method: 'POST',
        headers: { 'content-type': 'application/json', [CSRF_HEADER]: CSRF_HEADER_VALUE },
        body: JSON.stringify({ phone, plan, ...(promo.trim() ? { promoCode: promo.trim() } : {}) }),
      });
      const body: unknown = await res.json();
      if (res.ok) {
        const { paymentUrl } = body as { paymentUrl: string };
        window.location.assign(paymentUrl);
        return;
      }
      const code = apiErrorSchema.safeParse(body).data?.error.code;
      setError(
        KNOWN_ERRORS.includes(code as KnownError)
          ? t(`payment.error.${code as KnownError}`)
          : t('payment.error.generic'),
      );
    } catch {
      setError(t('payment.error.generic'));
    }
    setBusy(false);
  };

  return (
    <form className="stack" onSubmit={(e) => void submit(e)}>
      <fieldset className="stack fieldset-bare">
        <legend className="sr-only">{t('package.choose')}</legend>
        {plans.map((p) => {
          const featured = p.code === 'monthly';
          return (
            <label key={p.code} className={featured ? 'panel plan plan--featured' : 'panel plan'}>
              {featured ? <span className="plan__badge">{t('package.featured')}</span> : null}
              <span className="plan__name">
                <input
                  type="radio"
                  name="plan"
                  value={p.code}
                  checked={plan === p.code}
                  onChange={() => {
                    setPlan(p.code);
                  }}
                />{' '}
                {t(`package.${p.code}`)}
              </span>
              <span className="plan__price">{formatXaf(p.priceXaf, locale)}</span>
              <span>{t('package.duration', { days: p.durationDays })}</span>
            </label>
          );
        })}
      </fieldset>

      <div className="panel stack">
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
            aria-describedby="phone-hint"
          />
        </label>
        <p id="phone-hint" className="tip__meta">
          {t('package.phoneHint')}
        </p>
        <label className="field">
          {t('package.promo')}
          <input
            value={promo}
            onChange={(e) => {
              setPromo(e.target.value);
            }}
            maxLength={20}
            autoCapitalize="characters"
          />
        </label>
        {error ? (
          <p className="alert" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" className="button" disabled={busy || !selected}>
          {busy
            ? t('package.paying')
            : t('package.pay', { price: selected ? formatXaf(selected.priceXaf, locale) : '' })}
        </button>
      </div>
    </form>
  );
}
