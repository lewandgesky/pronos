import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createSerwistRoute } from '@serwist/turbopack';

// Revision of the precached offline page: the current commit, so each deploy refreshes it.
const revision =
  spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf-8' }).stdout.trim() || randomUUID();

export const { dynamic, dynamicParams, revalidate, generateStaticParams, GET } = createSerwistRoute(
  {
    additionalPrecacheEntries: [{ url: '/~offline', revision }],
    // Background pictures are fetched when first shown, never all at once at install (data plans).
    globIgnores: ['**/node_modules/**/*', 'public/backgrounds/**'],
    swSrc: 'src/app/sw.ts',
    useNativeEsbuild: true,
  },
);
