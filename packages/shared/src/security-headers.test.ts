import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, newNonce, STATIC_SECURITY_HEADERS } from './security-headers.ts';

describe('contentSecurityPolicy (§10)', () => {
  const prod = contentSecurityPolicy({ nonce: 'abc123', dev: false });

  it('allows only nonce-tagged scripts and styles, never inline or eval, in production', () => {
    expect(prod).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(prod).toContain("style-src 'self' 'nonce-abc123'");
    expect(prod).not.toContain('unsafe-inline');
    expect(prod).not.toContain('unsafe-eval');
  });

  it('forbids framing, plugins, base hijacking and foreign form targets', () => {
    for (const d of [
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "connect-src 'self'",
      'upgrade-insecure-requests',
    ])
      expect(prod).toContain(d);
  });

  it('relaxes only what React debugging and hot reload need in development', () => {
    const dev = contentSecurityPolicy({ nonce: 'n', dev: true });
    expect(dev).toContain("'unsafe-eval'");
    expect(dev).toContain("connect-src 'self' ws: wss:");
    expect(dev).not.toContain('unsafe-inline');
  });
});

describe('static security headers', () => {
  it('sets HSTS, nosniff, deny framing, a strict referrer and a restrictive permissions policy', () => {
    const map = new Map(STATIC_SECURITY_HEADERS.map((h) => [h.key, h.value]));
    expect(map.get('Strict-Transport-Security')).toMatch(/max-age=63072000/);
    expect(map.get('X-Content-Type-Options')).toBe('nosniff');
    expect(map.get('X-Frame-Options')).toBe('DENY');
    expect(map.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(map.get('Permissions-Policy')).toContain('camera=()');
  });
});

describe('newNonce', () => {
  it('returns 128 random bits in base64, different each time', () => {
    const a = newNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(newNonce()).not.toBe(a);
  });
});
