import { headers } from 'next/headers';
import { clientIp } from '../../../../server/payments/index.ts';
import { json, readJson, rejectCrossOrigin, unavailable } from '../../../../server/http.ts';
import { deviceLabel, handleRecoverVerify } from '../../../../server/session/handlers.ts';
import { getRecoveryDeps, setSessionCookie } from '../../../../server/session/index.ts';

/** POST /api/recover/verify (§8.1): { challengeId, code } -> sets the session cookie; 5 per hour. */
export async function POST(request: Request): Promise<Response> {
  const crossOrigin = rejectCrossOrigin(request);
  if (crossOrigin) return crossOrigin;
  const deps = getRecoveryDeps();
  if (!deps) return unavailable('recovery_unavailable');
  const parsed = await readJson(request);
  if ('error' in parsed) return parsed.error;
  const label = deviceLabel((await headers()).get('user-agent'));
  const res = await handleRecoverVerify(deps, parsed.body, await clientIp(), label);
  if (res.sessionId) await setSessionCookie(res.sessionId);
  return json(res.body, res.status);
}
