import { describe, expect, it } from 'vitest';
import { resolveViewer, type SessionStore } from './access.ts';
import { SESSION_TTL_SECONDS, signSession, verifySession } from './jwt.ts';
import { watermarkFor } from './watermark.ts';

const SID = '00000000-0000-4000-8000-0000000000a1';
const KEY = { kid: 'k1', secret: 'j'.repeat(48) };
const KEYS = { k1: KEY.secret };
const NOW = 1_800_000_000;
const WM_SECRET = 'w'.repeat(48);

const b64url = (s: string) => Buffer.from(s).toString('base64url');

describe('session JWT (ADR-08, §7.6): HS256 with kid', () => {
  it('round-trips sid, wm, iat and a 90-day exp', async () => {
    const token = await signSession({ sid: SID, wm: 'ABCDEFGH' }, KEY, NOW);
    const claims = await verifySession(token, KEYS, NOW + 10);
    expect(claims).toEqual({ sid: SID, wm: 'ABCDEFGH', iat: NOW, exp: NOW + SESSION_TTL_SECONDS });
    const header = JSON.parse(
      Buffer.from(token.split('.')[0] ?? '', 'base64url').toString(),
    ) as object;
    expect(header).toEqual({ alg: 'HS256', typ: 'JWT', kid: 'k1' });
  });

  it('rejects an expired token', async () => {
    const token = await signSession({ sid: SID, wm: 'ABCDEFGH' }, KEY, NOW);
    expect(await verifySession(token, KEYS, NOW + SESSION_TTL_SECONDS + 1)).toBeNull();
  });

  it('rejects a modified payload', async () => {
    const token = await signSession({ sid: SID, wm: 'ABCDEFGH' }, KEY, NOW);
    const [h, , s] = token.split('.');
    const forged = b64url(
      JSON.stringify({
        sid: '00000000-0000-4000-8000-0000000000b2',
        wm: 'ABCDEFGH',
        iat: NOW,
        exp: NOW + 99,
      }),
    );
    expect(await verifySession(`${h ?? ''}.${forged}.${s ?? ''}`, KEYS, NOW)).toBeNull();
  });

  it('rejects alg "none" and any algorithm other than HS256', async () => {
    const payload = b64url(JSON.stringify({ sid: SID, wm: 'ABCDEFGH', iat: NOW, exp: NOW + 99 }));
    for (const alg of ['none', 'HS512', 'RS256']) {
      const header = b64url(JSON.stringify({ alg, typ: 'JWT', kid: 'k1' }));
      expect(await verifySession(`${header}.${payload}.`, KEYS, NOW)).toBeNull();
    }
  });

  it('rejects an unknown kid or another secret', async () => {
    expect(
      await verifySession(
        await signSession({ sid: SID, wm: 'A' }, { kid: 'k9', secret: KEY.secret }, NOW),
        KEYS,
        NOW,
      ),
    ).toBeNull();
    expect(
      await verifySession(
        await signSession({ sid: SID, wm: 'A' }, { kid: 'k1', secret: 'x'.repeat(48) }, NOW),
        KEYS,
        NOW,
      ),
    ).toBeNull();
  });

  it('accepts a previous key during rotation (kid header)', async () => {
    const token = await signSession(
      { sid: SID, wm: 'ABCDEFGH' },
      { kid: 'k0', secret: 'o'.repeat(48) },
      NOW,
    );
    expect(await verifySession(token, { ...KEYS, k0: 'o'.repeat(48) }, NOW)).not.toBeNull();
  });

  it.each(['', 'a.b', 'a.b.c.d', 'not a token'])('rejects malformed token %j', async (token) => {
    expect(await verifySession(token, KEYS, NOW)).toBeNull();
  });
});

describe('watermark (§7.6): base32(HMAC(WATERMARK_SECRET, sid))[0:8]', () => {
  it('is 8 base32 characters, stable per session, different between sessions', async () => {
    const a = await watermarkFor(SID, WM_SECRET);
    expect(a).toMatch(/^[A-Z2-7]{8}$/);
    expect(await watermarkFor(SID, WM_SECRET)).toBe(a);
    expect(await watermarkFor('00000000-0000-4000-8000-0000000000b2', WM_SECRET)).not.toBe(a);
  });
});

describe('resolveViewer (INV-15: a valid JWT is never enough, the database decides)', () => {
  const store = (status: string): SessionStore => ({
    access: () =>
      Promise.resolve({ status: status as 'ok', expiresAt: '2026-12-01T00:00:00.000Z' }),
  });

  async function cookie() {
    return signSession({ sid: SID, wm: await watermarkFor(SID, WM_SECRET) }, KEY, NOW);
  }

  it('no cookie: anonymous', async () => {
    const viewer = await resolveViewer(undefined, { keys: KEYS, store: store('ok'), now: NOW });
    expect(viewer).toEqual({ hasVipAccess: false, status: 'anonymous' });
  });

  it('valid cookie and active session: VIP access with the watermark', async () => {
    const viewer = await resolveViewer(await cookie(), {
      keys: KEYS,
      store: store('ok'),
      now: NOW,
    });
    expect(viewer.hasVipAccess).toBe(true);
    expect(viewer.status).toBe('ok');
    expect(viewer.watermark).toMatch(/^[A-Z2-7]{8}$/);
  });

  it.each(['revoked', 'banned', 'expired', 'unknown'])(
    'valid JWT but session %s in the database: no access',
    async (status) => {
      const viewer = await resolveViewer(await cookie(), {
        keys: KEYS,
        store: store(status),
        now: NOW,
      });
      expect(viewer).toMatchObject({ hasVipAccess: false, status });
    },
  );

  it('a forged or expired token is an invalid session, the database is not even asked', async () => {
    let asked = false;
    const spy: SessionStore = {
      access: () => {
        asked = true;
        return Promise.resolve({ status: 'ok', expiresAt: null });
      },
    };
    const viewer = await resolveViewer('a.b.c', { keys: KEYS, store: spy, now: NOW });
    expect(viewer).toEqual({ hasVipAccess: false, status: 'invalid' });
    expect(asked).toBe(false);
  });
});
