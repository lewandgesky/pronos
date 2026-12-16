import { expect, test } from '@playwright/test';

/**
 * End to end with the Fapshi mock (PAYMENT_PROVIDER=mock in the Edge Functions), against the full
 * local stack (Supabase with Edge Functions, web on Supabase). Run with playwright.payments.config.ts
 * (CI job "e2e", or locally once Docker is installed).
 *
 * T-15 (§12): direct pay (mock, approved at once) -> return page polls -> payment-verify asks the
 * provider -> fn_confirm_payment -> session claimed on this device -> VIP unlocked -> watermark.
 * The creator link part of T-15 arrives with referrals (M5).
 */
const CANARY = 'CANARY_VIP_7f3a';

test('T-15: mock payment unlocks VIP on this device, tips carry the watermark', async ({
  page,
  browser,
}) => {
  await page.goto('/package');
  await page.getByLabel(/Hebdomadaire/).check();
  // Sandbox test number that always succeeds (docs.fapshi.com, MTN Cameroon).
  await page.getByLabel('Numéro Mobile Money (MTN ou Orange)').fill('6 70 00 00 00');
  await page.getByRole('button', { name: /Payer 600/ }).click();

  // Direct pay: no provider page, the payer approves on the phone while our page waits.
  await expect(page).toHaveURL(/\/pay\/return\?order=[0-9a-f-]{36}$/);
  await expect(page.getByText('Paiement confirmé, merci !')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Accès VIP activé sur cet appareil.')).toBeVisible();

  // The same order does not open a second session (§7.6).
  const order = new URL(page.url()).searchParams.get('order') ?? '';
  const again = await page.request.get(`/api/payments/${order}/status`);
  expect(await again.json()).toEqual({ status: 'confirmed', access: 'claimed' });

  // VIP unlocked: the content is served, with the watermark.
  await page.getByRole('link', { name: 'Voir les sections VIP' }).click();
  await page.locator('.section-card').first().click();
  await expect(page).toHaveURL(/\/s\/special-vip$/);
  await expect(page.getByText(CANARY).first()).toBeVisible();
  await expect(page.getByTestId('watermark').first()).toBeVisible();
  const api = await page.request.get('/api/tips?section=special-vip');
  expect(api.status()).toBe(200);
  expect(((await api.json()) as { wm?: string }).wm).toMatch(/^[A-Z2-7]{8}$/);
  expect(api.headers()['cache-control']).toBe('private, no-store');

  // T-19 / T-04: right after, a visitor without a session gets 402 and no content.
  const stranger = await browser.newContext();
  const res = await stranger.request.get('/api/tips?section=special-vip');
  expect(res.status()).toBe(402);
  expect(await res.text()).not.toContain(CANARY);
  const html = await (await stranger.request.get('/s/special-vip')).text();
  expect(html).not.toContain(CANARY);
  await stranger.close();

  // Settings show the subscription and this device.
  await page.goto('/settings');
  await expect(page.getByText(/Actif jusqu’au/)).toBeVisible();
  await expect(page.getByText('Cet appareil')).toBeVisible();
});

test('T-04: a forged session cookie gets 401, not content', async ({ request }) => {
  // Sent as a raw header: the browser refuses to store a Secure __Host- cookie for http://localhost.
  const res = await request.get('/api/tips?section=special-vip', {
    headers: { cookie: '__Host-session=eyJhbGciOiJub25lIn0.e30.' },
  });
  expect(res.status()).toBe(401);
  expect(await res.text()).not.toContain(CANARY);
});

test('a declined payment (sandbox failing number) ends as failed', async ({ page }) => {
  await page.goto('/package');
  await page.getByLabel(/Hebdomadaire/).check();
  await page.getByLabel('Numéro Mobile Money (MTN ou Orange)').fill('6 70 00 00 01');
  await page.getByRole('button', { name: /Payer 600/ }).click();
  await expect(page).toHaveURL(/\/pay\/return\?order=[0-9a-f-]{36}$/);
  await expect(page.getByText("Le paiement n'a pas abouti.")).toBeVisible({ timeout: 60_000 });
});

test('an invalid number is refused before any order is created', async ({ page }) => {
  await page.goto('/package');
  await page.getByLabel('Numéro Mobile Money (MTN ou Orange)').fill('0707070707');
  await page.getByRole('button', { name: /Payer/ }).click();
  // Next.js adds its own route announcer (role alert): target ours by its text.
  await expect(
    page.getByRole('alert').filter({ hasText: 'numéro mobile camerounais' }),
  ).toBeVisible();
});

test('the status of an unknown order is a 404', async ({ request }) => {
  const res = await request.get('/api/payments/00000000-0000-4000-8000-0000000000ff/status');
  expect(res.status()).toBe(404);
});
