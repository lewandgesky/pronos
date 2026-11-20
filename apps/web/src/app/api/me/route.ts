import { json, unavailable } from '../../../server/http.ts';
import { handleMe } from '../../../server/session/handlers.ts';
import { getMeDeps, getViewer, slideSession } from '../../../server/session/index.ts';

/** GET /api/me (§8.1): { expiresAt, active, plan, devices[] } for the current session. */
export async function GET(): Promise<Response> {
  const deps = getMeDeps();
  if (!deps) return unavailable('sessions_unavailable');
  const viewer = await getViewer();
  const res = await handleMe(deps, viewer);
  await slideSession(viewer);
  return json(res.body, res.status);
}
