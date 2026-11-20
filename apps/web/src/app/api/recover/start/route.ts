import { clientIp } from '../../../../server/payments/index.ts';
import { json, readJson, rejectCrossOrigin, unavailable } from '../../../../server/http.ts';
import { handleRecoverStart } from '../../../../server/session/handlers.ts';
import { getRecoveryDeps } from '../../../../server/session/index.ts';

/** POST /api/recover/start (§8.1, O-05): { phone } -> { challengeId }; 3 per hour per number. */
export async function POST(request: Request): Promise<Response> {
  const crossOrigin = rejectCrossOrigin(request);
  if (crossOrigin) return crossOrigin;
  const deps = getRecoveryDeps();
  if (!deps) return unavailable('recovery_unavailable');
  const parsed = await readJson(request);
  if ('error' in parsed) return parsed.error;
  const res = await handleRecoverStart(deps, parsed.body, await clientIp());
  return json(res.body, res.status);
}
