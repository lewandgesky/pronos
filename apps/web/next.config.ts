import { withSerwist } from '@serwist/turbopack';
import { STATIC_SECURITY_HEADERS } from '@pronostics/shared';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Lets a verification build run next to a live server (e.g. NEXT_DIST_DIR=.next-verify).
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@pronostics/shared', '@pronostics/ui'],
  // The dev fixture is read at runtime with fs, never bundled (T-05).
  outputFileTracingExcludes: { '*': ['./dev-fixtures/**'] },
  serverExternalPackages: ['esbuild'],
  // §10 (M8): on every response; the per-request CSP with its nonce is set in src/proxy.ts.
  headers() {
    return Promise.resolve([{ source: '/:path*', headers: [...STATIC_SECURITY_HEADERS] }]);
  },
};

export default withSerwist(nextConfig);
