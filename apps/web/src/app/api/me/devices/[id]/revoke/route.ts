import { json, rejectCrossOrigin, unavailable } from '../../../../../../server/http.ts';
import { handleRevokeDevice } from '../../../../../../server/session/handlers.ts';
import {
  clearSessionCookie,
  getMeDeps,
  getViewer,
} from '../../../../../../server/session/index.ts';

/** POST /api/me/devices/{id}/revoke (§8.1): revoke one of the own devices -> 204. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const crossOrigin = rejectCrossOrigin(request);
  if (crossOrigin) return crossOrigin;
  const deps = getMeDeps();
  if (!deps) return unavailable('sessions_unavailable');
  const { id } = await context.params;
  const res = await handleRevokeDevice(deps, await getViewer(), id);
  if (res.clearCookie) await clearSessionCookie();
  return json(res.body, res.status);
}
