import { CSRF_HEADER, CSRF_HEADER_VALUE } from '@pronostics/shared';
import { describe, expect, it } from 'vitest';
import { MAX_BODY, readJson, rejectCrossOrigin } from './http.ts';

const URL_ = 'https://tonapp.app/api/recover/start';

function post(headers: Record<string, string>, body = '{}'): Request {
  return new Request(URL_, { method: 'POST', headers, body });
}

describe('rejectCrossOrigin (§10 CSRF)', () => {
  it('lets a same-origin call with the custom header through', () => {
    expect(
      rejectCrossOrigin(post({ origin: 'https://tonapp.app', [CSRF_HEADER]: CSRF_HEADER_VALUE })),
    ).toBeNull();
    // Some same-origin requests carry no Origin: the header alone is then required.
    expect(rejectCrossOrigin(post({ [CSRF_HEADER]: CSRF_HEADER_VALUE }))).toBeNull();
  });

  it('refuses another origin, even with the header', () => {
    const res = rejectCrossOrigin(
      post({ origin: 'https://evil.example', [CSRF_HEADER]: CSRF_HEADER_VALUE }),
    );
    expect(res?.status).toBe(403);
  });

  it('refuses a same-origin call without the custom header (plain HTML form)', () => {
    expect(rejectCrossOrigin(post({ origin: 'https://tonapp.app' }))?.status).toBe(403);
    expect(
      rejectCrossOrigin(post({ origin: 'https://tonapp.app', [CSRF_HEADER]: 'other' }))?.status,
    ).toBe(403);
  });

  it('answers with no-store and a generic error', async () => {
    const res = rejectCrossOrigin(post({}));
    expect(res?.headers.get('cache-control')).toBe('private, no-store');
    expect(await res?.json()).toEqual({ error: { code: 'forbidden', message: 'Forbidden' } });
  });
});

describe('readJson', () => {
  it('refuses a body over 16 KB with 413', async () => {
    const parsed = await readJson(post({}, JSON.stringify({ x: 'a'.repeat(MAX_BODY) })));
    expect('error' in parsed && parsed.error.status).toBe(413);
  });

  it('refuses malformed JSON with 400', async () => {
    const parsed = await readJson(post({}, '{nope'));
    expect('error' in parsed && parsed.error.status).toBe(400);
  });
});
