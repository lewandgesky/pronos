/**
 * Web Push without a dependency (M7, like the M4 JWTs): message encryption RFC 8291 (aes128gcm,
 * RFC 8188) and VAPID authorization RFC 8292, with Web Crypto only. Server-side only: the VAPID
 * private key never reaches the browser (INV-09). Checked against the RFC 8291 Appendix A vector.
 */
const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();

/** Byte arrays backed by a plain ArrayBuffer (what Web Crypto and fetch accept as BufferSource). */
export type Bytes = Uint8Array<ArrayBuffer>;

export function b64urlEncode(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

export function b64urlDecode(text: string): Bytes {
  return new Uint8Array(Buffer.from(text, 'base64url'));
}

function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

async function hmac(key: Bytes, data: Bytes): Promise<Bytes> {
  const k = await subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await subtle.sign('HMAC', k, data));
}

/** HKDF with SHA-256 for outputs of at most 32 bytes (one block), as RFC 8291 uses it. */
async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, length: number) {
  const prk = await hmac(salt, ikm);
  return (await hmac(prk, concat(info, new Uint8Array([1])))).slice(0, length);
}

function jwkFromRaw(publicRaw: Uint8Array, d?: string): JsonWebKey {
  if (publicRaw.length !== 65 || publicRaw[0] !== 4) throw new Error('invalid_key');
  return {
    kty: 'EC',
    crv: 'P-256',
    x: b64urlEncode(publicRaw.slice(1, 33)),
    y: b64urlEncode(publicRaw.slice(33, 65)),
    ...(d ? { d } : {}),
    ext: true,
  };
}

export interface EcdhKeyPair {
  privateKey: CryptoKey;
  publicRaw: Bytes;
}

/** An ECDH P-256 key pair from base64url public (65 bytes) and private (32 bytes) parts. */
export async function importEcdhKeyPair(
  publicKey: string,
  privateKey: string,
): Promise<EcdhKeyPair> {
  const publicRaw = b64urlDecode(publicKey);
  const key = await subtle.importKey(
    'jwk',
    jwkFromRaw(publicRaw, privateKey),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits'],
  );
  return { privateKey: key, publicRaw };
}

async function newEcdhKeyPair(): Promise<EcdhKeyPair> {
  const pair = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ]);
  return {
    privateKey: pair.privateKey,
    publicRaw: new Uint8Array(await subtle.exportKey('raw', pair.publicKey)),
  };
}

export interface EncryptInput {
  plaintext: Bytes;
  /** Browser subscription key p256dh (65 bytes) and auth secret (16 bytes). */
  uaPublic: Bytes;
  authSecret: Bytes;
  /** Tests only: fixed sender key and salt. A fresh pair and salt are used otherwise. */
  sender?: EcdhKeyPair;
  salt?: Bytes;
}

const RECORD_SIZE = 4096;

/** Body of a Web Push message: header (salt, rs, keyid) + one aes128gcm record (RFC 8291 §4). */
export async function encryptPayload(input: EncryptInput): Promise<Bytes> {
  if (input.uaPublic.length !== 65 || input.uaPublic[0] !== 4 || input.authSecret.length !== 16) {
    throw new Error('invalid_subscription_keys');
  }
  if (input.plaintext.length > 3993) throw new Error('payload_too_large');
  const sender = input.sender ?? (await newEcdhKeyPair());
  const salt = input.salt ?? globalThis.crypto.getRandomValues(new Uint8Array(16));

  const uaKey = await subtle.importKey(
    'raw',
    input.uaPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const ecdhSecret = new Uint8Array(
    await subtle.deriveBits({ name: 'ECDH', public: uaKey }, sender.privateKey, 256),
  );
  const keyInfo = concat(enc.encode('WebPush: info\0'), input.uaPublic, sender.publicRaw);
  const ikm = await hkdf(input.authSecret, ecdhSecret, keyInfo, 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

  const key = await subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const padded = concat(input.plaintext, new Uint8Array([2])); // last record delimiter
  const ciphertext = new Uint8Array(
    await subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, padded),
  );

  const header = new Uint8Array(16 + 4 + 1 + sender.publicRaw.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = sender.publicRaw.length;
  header.set(sender.publicRaw, 21);
  return concat(header, ciphertext);
}

export interface VapidInput {
  endpoint: string;
  /** mailto: or https: contact of the sender (RFC 8292 §2.1). */
  subject: string;
  publicKey: string;
  privateKey: string;
  now?: number;
}

const VAPID_TTL_SECONDS = 12 * 3600; // RFC 8292: at most 24 hours

/** `Authorization: vapid t=<ES256 JWT>, k=<public key>` for one push service origin. */
export async function vapidAuthorization(input: VapidInput): Promise<string> {
  const exp = Math.floor((input.now ?? Date.now()) / 1000) + VAPID_TTL_SECONDS;
  const encodeJson = (value: unknown) => b64urlEncode(enc.encode(JSON.stringify(value)));
  const unsigned = `${encodeJson({ typ: 'JWT', alg: 'ES256' })}.${encodeJson({
    aud: new URL(input.endpoint).origin,
    exp,
    sub: input.subject,
  })}`;
  const key = await subtle.importKey(
    'jwk',
    jwkFromRaw(b64urlDecode(input.publicKey), input.privateKey),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  // Web Crypto returns the raw r || s signature that JWS ES256 expects.
  const signature = new Uint8Array(
    await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(unsigned)),
  );
  return `vapid t=${unsigned}.${b64urlEncode(signature)}, k=${input.publicKey}`;
}
