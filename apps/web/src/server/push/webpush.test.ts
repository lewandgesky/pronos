import { describe, expect, it } from 'vitest';
import {
  b64urlDecode,
  b64urlEncode,
  encryptPayload,
  importEcdhKeyPair,
  vapidAuthorization,
} from './webpush.ts';

/** RFC 8291 Appendix A: intermediate values for encryption (aes128gcm, rs = 4096). */
const RFC = {
  plaintext: 'V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24',
  asPublic:
    'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  uaPublic:
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  authSecret: 'BTBZMqHH6r4Tts7J_aSIgg',
  header:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  ciphertext: '8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ',
};

describe('Web Push message encryption (RFC 8291, aes128gcm)', () => {
  it('reproduces the RFC 8291 Appendix A message byte for byte', async () => {
    const body = await encryptPayload({
      plaintext: b64urlDecode(RFC.plaintext),
      uaPublic: b64urlDecode(RFC.uaPublic),
      authSecret: b64urlDecode(RFC.authSecret),
      sender: await importEcdhKeyPair(RFC.asPublic, RFC.asPrivate),
      salt: b64urlDecode(RFC.salt),
    });
    expect(b64urlEncode(body)).toBe(
      b64urlEncode(new Uint8Array([...b64urlDecode(RFC.header), ...b64urlDecode(RFC.ciphertext)])),
    );
  });

  it('uses a fresh key and salt for every message by default', async () => {
    const input = {
      plaintext: new TextEncoder().encode('{"title":"x"}'),
      uaPublic: b64urlDecode(RFC.uaPublic),
      authSecret: b64urlDecode(RFC.authSecret),
    };
    const a = await encryptPayload(input);
    const b = await encryptPayload(input);
    expect(b64urlEncode(a)).not.toBe(b64urlEncode(b));
    expect(a.length).toBe(86 + input.plaintext.length + 1 + 16); // header + padded text + GCM tag
  });

  it('refuses a malformed browser key', async () => {
    await expect(
      encryptPayload({
        plaintext: new Uint8Array([1]),
        uaPublic: new Uint8Array(10),
        authSecret: new Uint8Array(16),
      }),
    ).rejects.toThrow('invalid_subscription_keys');
  });
});

describe('VAPID (RFC 8292)', () => {
  it('signs an ES256 JWT for the push service origin, valid 12 hours, verifiable with k', async () => {
    const now = Date.parse('2026-11-27T12:00:00Z');
    const header = await vapidAuthorization({
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      subject: 'mailto:support@example.com',
      publicKey: RFC.asPublic,
      privateKey: RFC.asPrivate,
      now,
    });
    const match = /^vapid t=([^,]+), k=(.+)$/.exec(header);
    expect(match?.[2]).toBe(RFC.asPublic);
    const [h, p, s] = (match?.[1] ?? '').split('.');
    expect(JSON.parse(new TextDecoder().decode(b64urlDecode(h ?? '')))).toEqual({
      typ: 'JWT',
      alg: 'ES256',
    });
    expect(JSON.parse(new TextDecoder().decode(b64urlDecode(p ?? '')))).toEqual({
      aud: 'https://fcm.googleapis.com',
      exp: now / 1000 + 12 * 3600,
      sub: 'mailto:support@example.com',
    });
    const key = await crypto.subtle.importKey(
      'raw',
      b64urlDecode(RFC.asPublic),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      b64urlDecode(s ?? ''),
      new TextEncoder().encode(`${h ?? ''}.${p ?? ''}`),
    );
    expect(ok).toBe(true);
  });
});
