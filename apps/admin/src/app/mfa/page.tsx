import { redirect } from 'next/navigation';
import { getTranslator } from '../../i18n/server.ts';
import { createAuthClient } from '../../server/context.ts';
import { isDevMode } from '../../server/env.ts';
import { verifyMfaAction } from '../login/actions.ts';

interface Props {
  searchParams: Promise<{ error?: string }>;
}

/**
 * INV-14: TOTP is mandatory. First visit: enroll (QR code + manual key). Next visits: challenge.
 * Leftover unverified factors are removed before a new enrollment.
 */
export default async function MfaPage({ searchParams }: Props) {
  if (isDevMode()) redirect('/tips');
  const { t } = await getTranslator();
  const { error } = await searchParams;

  const auth = await createAuthClient();
  const { data: aal } = await auth.auth.mfa.getAuthenticatorAssuranceLevel();
  if (!aal) redirect('/login');
  if (aal.currentLevel === 'aal2') redirect('/tips');

  const { data: factors } = await auth.auth.mfa.listFactors();
  // listFactors().totp only contains verified TOTP factors.
  const verified = factors?.totp[0];

  let factorId: string;
  let qrCode: string | null = null;
  let secret: string | null = null;
  if (verified) {
    factorId = verified.id;
  } else {
    for (const stale of factors?.all.filter((f) => f.status === 'unverified') ?? []) {
      await auth.auth.mfa.unenroll({ factorId: stale.id });
    }
    const { data: enrolled, error: enrollError } = await auth.auth.mfa.enroll({
      factorType: 'totp',
    });
    if (enrollError) redirect('/login?error=invalid');
    factorId = enrolled.id;
    qrCode = enrolled.totp.qr_code;
    secret = enrolled.totp.secret;
  }

  return (
    <main className="admin-main">
      <h1 className="page-title">{t('mfa.title')}</h1>
      <form action={verifyMfaAction} className="panel stack">
        {error ? (
          <p className="alert" role="alert">
            {t('mfa.error')}
          </p>
        ) : null}
        {qrCode ? (
          <>
            <p>{t('mfa.enroll')}</p>
            {/* Supabase returns the QR code as an SVG data URL. */}
            <img src={qrCode} alt={t('mfa.qrAlt')} width={200} height={200} />
            {secret ? <p className="muted">{t('mfa.secret', { secret })}</p> : null}
          </>
        ) : (
          <p>{t('mfa.challenge')}</p>
        )}
        <input type="hidden" name="factorId" value={factorId} />
        <label className="field">
          {t('mfa.code')}
          <input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            required
          />
        </label>
        <button type="submit" className="button">
          {t('mfa.submit')}
        </button>
      </form>
    </main>
  );
}
