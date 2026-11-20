import { expect, test } from '@playwright/test';

/**
 * M3 end to end with the mock provider, against the full local stack (Supabase with Edge
 * Functions, relay in mock mode, web on Supabase): /package -> relay mock page -> webhook ->
 * relay re-verification -> signed event -> payment-webhook -> fn_confirm_payment -> confirmed.
 * Run with playwright.payments.config.ts (CI job "e2e", or locally once Docker is installed).
 */
test('a mock Mobile Money payment ends with a confirmed order', async ({ page }) => {
  await page.goto('/package');
  await page.getByLabel(/Hebdomadaire/).check();
  await page.getByLabel('Numéro Mobile Money (MTN ou Orange)').fill('6 77 00 11 22');
  await page.getByRole('button', { name: /Payer 600/ }).click();

  // Relay mock payment page (stands in for the provider's page).
  await expect(page.getByRole('heading', { name: 'Mock Mobile Money' })).toBeVisible();
  await page.getByRole('button', { name: 'Pay' }).click();

  await expect(page).toHaveURL(/\/pay\/return\?order=[0-9a-f-]{36}$/);
  await expect(page.getByText('Paiement confirmé, merci !')).toBeVisible({ timeout: 60_000 });

  const order = new URL(page.url()).searchParams.get('order') ?? '';
  const status = await page.request.get(`/api/payments/${order}/status`);
  expect(await status.json()).toEqual({ status: 'confirmed' });
});

test('an invalid number is refused before any order is created', async ({ page }) => {
  await page.goto('/package');
  await page.getByLabel('Numéro Mobile Money (MTN ou Orange)').fill('0707070707');
  await page.getByRole('button', { name: /Payer/ }).click();
  await expect(page.getByRole('alert')).toContainText('numéro mobile camerounais');
});

test('the status of an unknown order is a 404', async ({ request }) => {
  const res = await request.get('/api/payments/00000000-0000-4000-8000-0000000000ff/status');
  expect(res.status()).toBe(404);
});
