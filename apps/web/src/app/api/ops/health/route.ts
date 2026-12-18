import { rpc, getServiceDb } from '../../../../server/db.ts';
import { getWebEnv } from '../../../../server/env.ts';
import { json, unavailable } from '../../../../server/http.ts';
import { handleOpsHealth } from '../../../../server/ops/health.ts';

export const dynamic = 'force-dynamic';

/**
 * GET /api/ops/health (§13, M8): read by the alerting job every 15 minutes with
 * `Authorization: Bearer OPS_HEALTH_SECRET`. 200 = quiet, 503 = alerts (codes and counts only).
 */
export async function GET(request: Request): Promise<Response> {
  const secret = getWebEnv().OPS_HEALTH_SECRET;
  const db = getServiceDb();
  if (!secret || !db) return unavailable('ops_unavailable');
  const res = await handleOpsHealth(
    { secret, metrics: () => rpc(db, 'fn_ops_health', {}) },
    request.headers.get('authorization'),
  );
  return json(res.body, res.status);
}
