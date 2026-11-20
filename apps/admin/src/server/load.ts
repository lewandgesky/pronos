import { redirect } from 'next/navigation';
import type { z } from 'zod';
import { ACTIONS, runAction, type ActionName } from './actions.ts';
import { getActionDeps } from './context.ts';

/**
 * Data loading for admin server components, through the same guarded runAction as writes.
 * Not signed in -> /login; MFA missing -> /mfa; forbidden -> null (the page shows a message).
 */
export async function loadAdmin<N extends ActionName>(
  name: N,
  input: unknown,
): Promise<z.output<(typeof ACTIONS)[N]['output']> | null> {
  const res = await runAction(name, input, await getActionDeps());
  if (res.status === 401) redirect('/login?error=expired');
  const code = (res.body as { error?: { code?: string } }).error?.code;
  if (res.status === 403 && code === 'mfa_required') redirect('/mfa');
  if (res.status !== 200) return null;
  return res.body as z.output<(typeof ACTIONS)[N]['output']>;
}
