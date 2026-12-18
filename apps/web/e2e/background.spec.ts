import { expect, test } from '@playwright/test';

/** Q-54: a random picture behind the pages, replaced after 5 minutes. */
test('the background picture changes after 5 minutes and survives a page change', async ({
  page,
}) => {
  await page.clock.install();
  await page.goto('/');
  const picture = page.locator('img.app-background');
  await expect(picture).toBeVisible();
  const first = await picture.getAttribute('src');
  expect(first).toMatch(/^\/backgrounds\/bg-[1-8]\.webp$/);

  await page.goto('/vip');
  await expect(picture).toHaveAttribute('src', first ?? '');

  await page.clock.fastForward('05:01');
  await expect(picture).not.toHaveAttribute('src', first ?? '');
});
