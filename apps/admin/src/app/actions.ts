'use server';

import { apiErrorSchema } from '@pronostics/shared';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { ACTIONS, runAction, type ActionName } from '../server/actions.ts';
import { getActionDeps } from '../server/context.ts';

/**
 * The single server action used by the admin UI. It only forwards to runAction, which applies
 * the central guard (role + MFA + session limits), zod input/output validation and error mapping.
 * Server actions are also protected by Next's Origin check (CSRF, §10).
 */
export type AdminCallResult =
  { ok: true; data: unknown } | { ok: false; status: number; code: string };

const actionNameSchema = z.enum(Object.keys(ACTIONS) as [ActionName, ...ActionName[]]);
const READ_ONLY: ReadonlySet<ActionName> = new Set([
  'listSections',
  'listAllSections',
  'listTips',
  'listTipsToSettle',
  'listNotifications',
  'listReferralCodes',
  'listCommissions',
  'listPayouts',
]);

export async function callAdmin(name: string, input: unknown): Promise<AdminCallResult> {
  const parsedName = actionNameSchema.safeParse(name);
  if (!parsedName.success) return { ok: false, status: 400, code: 'invalid_request' };

  const res = await runAction(parsedName.data, input, await getActionDeps());
  if (res.status === 200) {
    if (!READ_ONLY.has(parsedName.data)) {
      revalidatePath('/tips');
      revalidatePath('/settle');
      revalidatePath('/notifications');
      revalidatePath('/codes');
      revalidatePath('/payouts');
      revalidatePath('/sections');
    }
    return { ok: true, data: res.body };
  }
  const error = apiErrorSchema.safeParse(res.body);
  return {
    ok: false,
    status: res.status,
    code: error.success ? error.data.error.code : 'internal_error',
  };
}
