/**
 * HTTP security headers (§10, M8), shared by the web app and the admin.
 *
 * - CSP with a per-request nonce and 'strict-dynamic': only the scripts Next.js renders (which it
 *   tags with the nonce) can run; no inline script or style attribute, no eval in production.
 * - frame-ancestors 'none' everywhere; HSTS for two years; no MIME sniffing; strict referrer;
 *   browser features the apps never use are turned off.
 */

export interface CspOptions {
  nonce: string;
  /** Development needs eval for React debugging and a websocket for hot reload. */
  dev: boolean;
}

export function contentSecurityPolicy({ nonce, dev }: CspOptions): string {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ['upgrade-insecure-requests']),
  ];
  return directives.join('; ');
}

/** Static headers for every response (pages, API, assets). */
export const STATIC_SECURITY_HEADERS: readonly { key: string; value: string }[] = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value:
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=(), ' +
      'accelerometer=(), gyroscope=(), magnetometer=(), browsing-topics=(), interest-cohort=()',
  },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];

/** 128 random bits, base64: a fresh CSP nonce for one response. */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/**
 * Custom header required on every browser mutation (§10, CSRF defence in depth with the Origin
 * check): a cross-site form cannot set it, and a cross-site fetch with it needs a CORS preflight
 * that our routes never grant.
 */
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'pronostics';
