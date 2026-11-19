// T-16 (§11): Lighthouse mobile >= 90 and performance budgets, blocking in CI.
// Run after `next build`: `pnpm --filter @pronostics/web lhci`.
const PORT = process.env.LHCI_PORT ?? '3300';

module.exports = {
  ci: {
    collect: {
      startServerCommand: `node node_modules/next/dist/bin/next start -p ${PORT}`,
      startServerReadyPattern: 'Ready',
      url: [
        `http://localhost:${PORT}/`,
        `http://localhost:${PORT}/vip`,
        `http://localhost:${PORT}/s/favorite-tips`,
      ],
      numberOfRuns: 3,
      settings: {
        // Lighthouse defaults to a mid-range mobile on a throttled 4G-like connection.
        chromeFlags: '--headless=new --no-sandbox',
      },
    },
    assert: {
      assertions: {
        'categories:performance': ['error', { minScore: 0.9, aggregationMethod: 'median-run' }],
        'categories:accessibility': ['error', { minScore: 0.9, aggregationMethod: 'median-run' }],
        'categories:best-practices': ['error', { minScore: 0.9, aggregationMethod: 'median-run' }],
        'largest-contentful-paint': [
          'error',
          { maxNumericValue: 2500, aggregationMethod: 'median-run' },
        ],
        'cumulative-layout-shift': [
          'error',
          { maxNumericValue: 0.1, aggregationMethod: 'median-run' },
        ],
        // Initial JavaScript <= 170 KB gzip for / (transfer size).
        'resource-summary:script:size': [
          'error',
          { maxNumericValue: 170 * 1024, aggregationMethod: 'median-run' },
        ],
      },
    },
    upload: { target: 'filesystem', outputDir: '.lighthouseci' },
  },
};
