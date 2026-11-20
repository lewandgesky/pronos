/**
 * §9: calls between the Edge Functions and the relay are signed.
 * X-Timestamp = unix seconds; X-Signature = hex(HMAC-SHA256(RELAY_SHARED_SECRET, ts + "." + body)).
 * Rejected beyond 5 minutes of skew; compared in constant time. Web Crypto only, so the same file
 * runs in Deno (Edge Functions) and Node (relay).
 */
export const MAX_SKEW_SECONDS = 300;

export type SignedHeaders = { 'x-timestamp': string; 'x-signature': string };
export type VerifyResult =
  { ok: true } | { ok: false; reason: 'missing' | 'stale' | 'bad_signature' };

const encoder = new TextEncoder();

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time comparison of two hex strings of the same expected length. */
function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function signRequest(
  secret: string,
  body: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<SignedHeaders> {
  const timestamp = String(nowSeconds);
  return { 'x-timestamp': timestamp, 'x-signature': await hmacHex(secret, `${timestamp}.${body}`) };
}

export async function verifyRequest(
  secret: string,
  body: string,
  headers: Partial<Record<string, string | null | undefined>>,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<VerifyResult> {
  const timestamp = headers['x-timestamp'];
  const signature = headers['x-signature'];
  if (
    !timestamp ||
    !signature ||
    !/^\d{1,12}$/.test(timestamp) ||
    !/^[0-9a-f]{64}$/.test(signature)
  ) {
    return { ok: false, reason: 'missing' };
  }
  if (Math.abs(nowSeconds - Number(timestamp)) > MAX_SKEW_SECONDS) {
    return { ok: false, reason: 'stale' };
  }
  const expected = await hmacHex(secret, `${timestamp}.${body}`);
  return timingSafeEqualHex(expected, signature)
    ? { ok: true }
    : { ok: false, reason: 'bad_signature' };
}

/**
 * Remembers accepted signatures for twice the skew window, so the exact same signed request cannot
 * be replayed while its timestamp is still fresh. In memory: one instance per process.
 */
export class ReplayGuard {
  readonly #seen = new Map<string, number>();

  firstSeen(signature: string, nowSeconds: number = Math.floor(Date.now() / 1000)): boolean {
    this.#prune(nowSeconds);
    if (this.#seen.has(signature)) return false;
    this.#seen.set(signature, nowSeconds);
    return true;
  }

  size(nowSeconds: number = Math.floor(Date.now() / 1000)): number {
    this.#prune(nowSeconds);
    return this.#seen.size;
  }

  #prune(nowSeconds: number): void {
    for (const [signature, seenAt] of this.#seen) {
      if (nowSeconds - seenAt > MAX_SKEW_SECONDS * 2) this.#seen.delete(signature);
    }
  }
}
