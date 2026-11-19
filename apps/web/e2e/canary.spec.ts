import { expect, test } from '@playwright/test';

/**
 * T-05 (INV-02), served half: the VIP canary of the dev seed never appears in served HTML or in
 * a public API response. The build half is scripts/check-canary.mjs.
 */
const CANARY = 'CANARY_VIP_7f3a';

const PAGES = [
  '/',
  '/vip',
  '/package',
  '/settings',
  '/s/privacy-policy',
  '/s/favorite-tips',
  '/s/special-vip',
  '/s/odds-50-vip',
  '/~offline',
];

for (const path of PAGES) {
  test(`no VIP canary in the HTML of ${path}`, async ({ request }) => {
    const res = await request.get(path);
    expect(res.status()).toBe(200);
    expect(await res.text()).not.toContain(CANARY);
  });
}

test('the locked VIP API answers 402 without content', async ({ request }) => {
  for (const section of ['special-vip', 'odds-50-vip']) {
    const res = await request.get(`/api/tips?section=${section}`);
    expect(res.status()).toBe(402);
    expect(res.headers()['cache-control']).toBe('private, no-store');
    const body = await res.text();
    expect(body).not.toContain(CANARY);
    expect(JSON.parse(body)).toMatchObject({ locked: true });
  }
});

test('no VIP canary in the rendered VIP page after hydration either', async ({ page }) => {
  await page.goto('/s/special-vip');
  await expect(page.getByRole('link', { name: 'Voir les offres' })).toBeVisible();
  // Wait for the client-side fake preview, so the check covers the hydrated DOM.
  await expect(page.locator('.paywall__preview .tip')).toHaveCount(3);
  expect(await page.content()).not.toContain(CANARY);
});
