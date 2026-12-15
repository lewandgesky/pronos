import { defineConfig, devices } from '@playwright/test';

/**
 * M3 payment e2e: needs the full local stack, started beforehand (see CI job "e2e"):
 * `supabase start` (with supabase/functions/.env), PAYMENT_PROVIDER=mock in that file, and this web build
 * with CONTENT_SOURCE=supabase. Not part of `pnpm e2e` (which runs on in-memory content).
 */
const PORT = Number(process.env.E2E_PORT ?? 3200);
const baseURL = `http://localhost:${String(PORT)}`;

export default defineConfig({
  testDir: './e2e-payments',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL,
    locale: 'fr-FR',
    trace: 'retain-on-failure',
    ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
  },
  projects: [{ name: 'mobile', use: { ...devices['Pixel 7'] } }],
  webServer: {
    command: `node node_modules/next/dist/bin/next start -p ${String(PORT)}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: {
      CONTENT_SOURCE: 'supabase',
      PUBLIC_APP_URL: baseURL,
      ...(process.env.NEXT_DIST_DIR ? { NEXT_DIST_DIR: process.env.NEXT_DIST_DIR } : {}),
    },
  },
});
