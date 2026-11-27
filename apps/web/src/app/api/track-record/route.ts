import { getContentRepository } from '../../../server/content/index.ts';
import { handleTrackRecordRequest } from '../../../server/content/handlers.ts';

/** GET /api/track-record (§8.1, M6): success rates 7 days, 30 days, overall, recent results. */
export async function GET(): Promise<Response> {
  const res = await handleTrackRecordRequest(getContentRepository());
  return Response.json(res.body, { status: res.status, headers: res.headers });
}
