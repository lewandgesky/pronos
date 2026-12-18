import { contentSecurityPolicy, newNonce } from '@pronostics/shared';
import { NextResponse, type NextRequest } from 'next/server';

/**
 * §10 (M8): a fresh CSP nonce per page. Next.js reads the CSP from the request headers and tags
 * its own scripts with the nonce; the layout reads `x-nonce` for the few scripts it renders.
 * Static headers (HSTS, nosniff...) come from next.config.ts for every response.
 */
export function proxy(request: NextRequest): NextResponse {
  const nonce = newNonce();
  const csp = contentSecurityPolicy({ nonce, dev: process.env.NODE_ENV === 'development' });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  // Pages only: API answers JSON, static files carry no script.
  matcher: [
    {
      source:
        '/((?!api/|_next/static|_next/image|serwist/|icons/|backgrounds/|favicon.ico|manifest.webmanifest|pwa-capture.js).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
