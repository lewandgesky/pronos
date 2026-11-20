import { withSerwist } from '@serwist/turbopack';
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
};

export default withSerwist(nextConfig);
