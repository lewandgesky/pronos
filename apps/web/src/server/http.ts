import { apiError, CSRF_HEADER, CSRF_HEADER_VALUE } from '@pronostics/shared';

/** Common guards of the mutation routes (§10): same origin, bounded JSON body, no caching. */
export const NO_STORE_HEADERS = { 'cache-control': 'private, no-store' };
export const MAX_BODY = 16 * 1024;

export function json(body: unknown, status: number): Response {
  return status === 204
    ? new Response(null, { status, headers: NO_STORE_HEADERS })
    : Response.json(body, { status, headers: NO_STORE_HEADERS });
}

/**
 * CSRF guard of every browser mutation (§10): the Origin, when sent, must be ours, and the custom
 * header must be present (a cross-site form cannot set it; a cross-site fetch would need a CORS
 * preflight we never grant). Returns a Response to send, or null when allowed.
 */
export function rejectCrossOrigin(
  request: Request,
  headers: Record<string, string> = NO_STORE_HEADERS,
): Response | null {
  const origin = request.headers.get('origin');
  const sameOrigin = !origin || origin === new URL(request.url).origin;
  if (!sameOrigin || request.headers.get(CSRF_HEADER) !== CSRF_HEADER_VALUE)
    return Response.json(apiError('forbidden', 'Forbidden'), { status: 403, headers });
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
