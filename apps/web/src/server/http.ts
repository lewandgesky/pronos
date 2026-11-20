import { apiError } from '@pronostics/shared';

/** Common guards of the mutation routes (§10): same origin, bounded JSON body, no caching. */
export const NO_STORE_HEADERS = { 'cache-control': 'private, no-store' };
const MAX_BODY = 16 * 1024;

export function json(body: unknown, status: number): Response {
  return status === 204
    ? new Response(null, { status, headers: NO_STORE_HEADERS })
    : Response.json(body, { status, headers: NO_STORE_HEADERS });
}

/** Refuses cross-origin mutations (CSRF). Returns a Response to send, or null when allowed. */
export function rejectCrossOrigin(request: Request): Response | null {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin)
    return json(apiError('forbidden', 'Forbidden'), 403);
  return null;
}

export async function readJson(request: Request): Promise<{ body: unknown } | { error: Response }> {
  const text = await request.text();
  if (text.length > MAX_BODY)
    return { error: json(apiError('payload_too_large', 'Too large'), 413) };
  try {
    return { body: JSON.parse(text) as unknown };
  } catch {
    return { error: json(apiError('invalid_request', 'Invalid request'), 400) };
  }
}

export function unavailable(code = 'unavailable'): Response {
  return json(apiError(code, 'Unavailable'), 503);
}
