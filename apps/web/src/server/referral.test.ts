import { describe, expect, it, vi } from 'vitest';
import { handleReferralLink } from './referral.ts';

vi.mock('./db.ts', () => ({ getServiceDb: () => null, rpc: vi.fn() }));

const SECURE = true;

describe('GET /c/{code} (§8.1)', () => {
  it('sets a 30-day httpOnly ref cookie for an active code and redirects home', async () => {
    const isActive = vi.fn(() => Promise.resolve(true));
    const res = await handleReferralLink('crea25', SECURE, isActive);
    expect(isActive).toHaveBeenCalledWith('CREA25');
    expect(res.location).toBe('/');
    expect(res.setCookie).toBe(
      'ref=CREA25; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax; Secure',
    );
  });

  it('ignores an unknown or inactive code silently', async () => {
    const res = await handleReferralLink('NOPE', SECURE, () => Promise.resolve(false));
    expect(res).toEqual({ location: '/', setCookie: null });
  });

  it('never looks up a malformed code', async () => {
    const isActive = vi.fn(() => Promise.resolve(true));
    const res = await handleReferralLink("x';--", SECURE, isActive);
    expect(isActive).not.toHaveBeenCalled();
    expect(res.setCookie).toBeNull();
  });

  it('still redirects when the lookup fails', async () => {
    const res = await handleReferralLink('CREA25', SECURE, () => Promise.reject(new Error('db')));
    expect(res).toEqual({ location: '/', setCookie: null });
  });

  it('omits Secure on plain http (local development)', async () => {
    const res = await handleReferralLink('CREA25', false, () => Promise.resolve(true));
    expect(res.setCookie).not.toContain('Secure');
  });
});
