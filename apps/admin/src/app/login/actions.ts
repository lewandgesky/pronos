'use server';

import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createAuthClient, getServiceClient } from '../../server/context.ts';
import { isDevMode } from '../../server/env.ts';
import { ACTIVITY_COOKIE } from '../../server/supabase/claims.ts';

/**
 * Admin sign-in (§10): email + password, then TOTP (aal2). After 5 failed attempts in 15 minutes
 * the email is locked for the rest of the window. The rate key is a hash: no email in clear.
 */
const MAX_FAILURES = 5;
const WINDOW = '15 minutes';

const loginSchema = z.object({ email: z.email().max(254), password: z.string().min(1).max(200) });
const codeSchema = z.object({ factorId: z.uuid(), code: z.string().regex(/^\d{6}$/) });

function rateKey(email: string): string {
  return `admin-login:${createHash('sha256').update(email.trim().toLowerCase()).digest('hex')}`;
}

export async function loginAction(formData: FormData): Promise<void> {
  if (isDevMode()) redirect('/tips');
  const input = loginSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  });
  if (!input.success) redirect('/login?error=invalid');

  const service = getServiceClient();
  const key = rateKey(input.data.email);
  const count = await service.rpc('rate_limit_count', {
    p_key: key,
    p_window: WINDOW,
  });
  if (count.error) redirect('/login?error=invalid');
  if (z.number().parse(count.data as unknown) >= MAX_FAILURES) redirect('/login?error=locked');

  const auth = await createAuthClient();
  const { error } = await auth.auth.signInWithPassword(input.data);
  if (error) {
    // Count failures only; the limit itself is enforced above.
    await service.rpc('rate_limit_hit', { p_key: key, p_limit: 1_000_000, p_window: WINDOW });
    redirect('/login?error=invalid');
  }
  redirect('/mfa');
}

export async function verifyMfaAction(formData: FormData): Promise<void> {
  if (isDevMode()) redirect('/tips');
  const input = codeSchema.safeParse({
    factorId: formData.get('factorId'),
    code: formData.get('code'),
  });
  if (!input.success) redirect('/mfa?error=invalid');
  const auth = await createAuthClient();
  const { error } = await auth.auth.mfa.challengeAndVerify(input.data);
  if (error) redirect('/mfa?error=invalid');
  redirect('/tips');
}

export async function logoutAction(): Promise<void> {
  if (!isDevMode()) {
    const auth = await createAuthClient();
    await auth.auth.signOut();
  }
  (await cookies()).delete(ACTIVITY_COOKIE);
  redirect('/login');
}
