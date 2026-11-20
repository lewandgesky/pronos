/**
 * Session token (ADR-08, §7.6): a compact HS256 JWT in an httpOnly cookie. Claims: sid (device
 * session id), wm (watermark code), iat, exp (90 days, sliding). Header carries `kid` for key
 * rotation. Web Crypto only, no dependency (decision M4). The token is never trusted alone: every
 * protected read re-checks the session in the database (INV-15).
 */
export const SESSION_TTL_SECONDS = 90 * 24 * 60 * 60;
const MAX_CLOCK_SKEW_SECONDS = 60;

export interface SessionClaims {
  sid: string;
  wm: string;
  iat: number;
  exp: number;
}

const encoder = new TextEncoder();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function b64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

function b64urlJson(value: unknown): string {
  return b64url(encoder.encode(JSON.stringify(value)));
}

function decodeJson(part: string): unknown {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

async function hmac(secret: string, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(data)));
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

export async function signSession(
  claims: { sid: string; wm: string },
  key: { kid: string; secret: string },
  nowSeconds: number,
): Promise<string> {
  const header = b64urlJson({ alg: 'HS256', typ: 'JWT', kid: key.kid });
  const payload = b64urlJson({
    sid: claims.sid,
    wm: claims.wm,
    iat: nowSeconds,
    exp: nowSeconds + SESSION_TTL_SECONDS,
  });
  const signature = b64url(await hmac(key.secret, `${header}.${payload}`));
  return `${header}.${payload}.${signature}`;
}

/** Returns the claims of a valid, unexpired token signed with a known key; null otherwise. */
export async function verifySession(
  token: string,
  keys: Readonly<Record<string, string>>,
  nowSeconds: number,
): Promise<SessionClaims | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerPart = '', payloadPart = '', signaturePart = ''] = parts;

  const header = decodeJson(headerPart) as { alg?: unknown; typ?: unknown; kid?: unknown } | null;
  if (header?.alg !== 'HS256' || header.typ !== 'JWT' || typeof header.kid !== 'string')
    return null;
  const secret = Object.hasOwn(keys, header.kid) ? keys[header.kid] : undefined;
  if (!secret) return null;

  const expected = await hmac(secret, `${headerPart}.${payloadPart}`);
  let given: Uint8Array;
  try {
    given = new Uint8Array(Buffer.from(signaturePart, 'base64url'));
  } catch {
    return null;
  }
  if (!timingSafeEqual(expected, given)) return null;

  const payload = decodeJson(payloadPart) as Partial<SessionClaims> | null;
  if (
    typeof payload?.sid !== 'string' ||
    !UUID.test(payload.sid) ||
    typeof payload.wm !== 'string' ||
    payload.wm.length > 16 ||
    !Number.isSafeInteger(payload.iat) ||
    !Number.isSafeInteger(payload.exp)
  ) {
    return null;
  }
  const iat = payload.iat as number;
  const exp = payload.exp as number;
  if (nowSeconds >= exp || iat > nowSeconds + MAX_CLOCK_SKEW_SECONDS) return null;
  return { sid: payload.sid, wm: payload.wm, iat, exp };
}
