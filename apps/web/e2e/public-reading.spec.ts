import { expect, test } from '@playwright/test';

/** M1 criteria: hubs read from `sections`, free tips readable, VIP opens the paywall, i18n. */

test('the Free hub shows the 8 Free cards of the capture plus Nos résultats (M6)', async ({
  page,
}) => {
  await page.goto('/');
  const cards = page.locator('.section-card');
  await expect(cards).toHaveCount(9);
  await expect(cards.first()).toHaveText(/Pronos favoris/);
  await expect(cards.last()).toHaveText(/Confidentialité/);
  await expect(page.getByRole('link', { name: 'Gratuit' })).toHaveAttribute('aria-current', 'page');
});

test('the VIP hub shows the 8 active VIP cards, not the inactive 9th', async ({ page }) => {
  await page.goto('/vip');
  await expect(page.locator('.section-card')).toHaveCount(8);
  await expect(page.getByText('VIP (à confirmer)')).toHaveCount(0);
});

test('a free section lists tips by day with kickoff time, odds and a textual result', async ({
  page,
}) => {
  await page.goto('/s/favorite-combo-tips');
  await expect(page.getByRole('heading', { name: 'Combinés favoris', level: 1 })).toBeVisible();
  await expect(page.locator('.day-bar').first()).toHaveText(
    /^\d{2}\.\d{2}\.\d{4} Combinés favoris$/,
  );
  await expect(page.getByText('Alpha Town')).toBeVisible();
  await expect(page.getByText('Beta Rovers')).toBeVisible();
  await expect(page.getByText('Cote totale')).toBeVisible();
  await expect(page.getByText('En attente').first()).toBeVisible();
});

test('Old tips shows the past days with their results (reference capture)', async ({ page }) => {
  await page.goto('/s/football-tips');
  await page.getByRole('link', { name: 'Anciens pronos' }).click();
  await expect(page).toHaveURL(/\/s\/football-tips\?view=old$/);
  await expect(page.getByRole('link', { name: 'Anciens pronos' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.locator('.day-bar')).toHaveCount(2);
  await expect(page.getByText('Gagné').first()).toBeVisible();
});

test('a VIP card opens the paywall with a fake client-side preview', async ({ page }) => {
  await page.goto('/vip');
  await page.locator('.section-card').first().click();
  await expect(page).toHaveURL(/\/s\/special-vip$/);
  await expect(page.getByRole('heading', { name: 'Section VIP' })).toBeVisible();
  await expect(page.locator('.paywall__preview .tip')).toHaveCount(3);
  await page.getByRole('link', { name: 'Voir les offres' }).click();
  await expect(page).toHaveURL(/\/package$/);
  // Prices of the offers, read from `plans` (one price element per offer).
  await expect(page.locator('.plan__price')).toHaveText(['600 FCFA', '2 000 FCFA']);
});

test('the language can be switched to English and back', async ({ page }) => {
  await page.goto('/settings');
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await page.goto('/');
  await expect(page.locator('.section-card').first()).toHaveText(/Favorite Tips/);
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Français' }).click();
  await expect(page.getByRole('heading', { name: 'Réglages' })).toBeVisible();
});

test('the privacy policy is published (Q-09, text ordered by the owner)', async ({ page }) => {
  await page.goto('/s/privacy-policy');
  await expect(page.getByRole('heading', { name: 'Confidentialité', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2 })).toHaveCount(10);
  await expect(page.locator('.legal')).not.toContainText('{'); // no unfilled placeholder
});

test('an unknown section is a 404', async ({ request }) => {
  expect((await request.get('/s/does-not-exist')).status()).toBe(404);
});
