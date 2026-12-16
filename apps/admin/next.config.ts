import { STATIC_SECURITY_HEADERS } from '@pronostics/shared';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@pronostics/shared', '@pronostics/ui'],
  headers() {
    // §10 (M8): static headers here; the per-request CSP with its nonce is set in src/proxy.ts.
    // The admin sends no referrer at all and must never be indexed.
    return Promise.resolve([
      {
        source: '/:path*',
        headers: [
          ...STATIC_SECURITY_HEADERS.filter((h) => h.key !== 'Referrer-Policy'),
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
    ]);
  },
};

export default nextConfig;
