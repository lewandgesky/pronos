import { expect, test } from '@playwright/test';

/**
 * T-16 (offline half, §11): once the service worker is installed, losing the network shows the
 * offline page instead of the browser error; /api/* is never answered from a cache.
 */
test('the shell is available offline', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // Make sure the page is controlled before cutting the network.
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);

  await context.setOffline(true);
  await page.goto('/vip').catch(() => undefined);
  await expect(page.getByRole('heading', { name: 'Vous êtes hors connexion' })).toBeVisible();

  const apiOffline = await page.evaluate(async () => {
    try {
      await fetch('/api/sections');
      return 'answered';
    } catch {
      return 'network-error';
    }
  });
  expect(apiOffline).toBe('network-error');
  await context.setOffline(false);
});

test('no HTML page and no API response is stored in the Cache Storage', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.goto('/s/favorite-tips');
  await page.goto('/s/special-vip');
  await page.evaluate(() => fetch('/api/sections'));

  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) urls.push(new URL(request.url).pathname);
    }
    return urls;
  });
  const allowed = (path: string) =>
    path === '/~offline' ||
    path.startsWith('/_next/static/') ||
    path.startsWith('/icons/') ||
    path === '/manifest.webmanifest' ||
    /\.(js|css|png|svg|webp|ico|woff2?)$/.test(path);
  expect(cached.filter((path) => !allowed(path))).toEqual([]);
});
