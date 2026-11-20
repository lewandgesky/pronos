/**
 * Phone number = subscriber identity (§1). Decision M3: Cameroon mobiles only (+237 6XXXXXXXX,
 * MTN and Orange Money). The number is normalized to E.164, then only its HMAC is stored
 * (ADR-04, INV-03): HMAC-SHA256(E.164, PHONE_HMAC_PEPPER). Web Crypto: runs in Node and Deno.
 */
const CAMEROON_MOBILE = /^6\d{8}$/;

export function normalizeCameroonMobile(input: string): string | null {
  const compact = input.replace(/[\s.\-()]/g, '');
  if (!/^\+?\d{9,14}$/.test(compact)) return null;
  let national = compact;
  if (national.startsWith('+237')) national = national.slice(4);
  else if (national.startsWith('00237')) national = national.slice(5);
  else if (national.startsWith('237') && national.length === 12) national = national.slice(3);
  else if (national.startsWith('+')) return null;
  return CAMEROON_MOBILE.test(national) ? `+237${national}` : null;
}

const encoder = new TextEncoder();

/** Hex HMAC-SHA256 of the E.164 number. Never log the input. */
export async function phoneIdentity(e164: string, pepper: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(pepper),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(e164));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** bytea literal accepted by PostgREST/Postgres for a 32-byte hash. */
export function toByteaHex(hex: string): string {
  return `\\x${hex}`;
}
