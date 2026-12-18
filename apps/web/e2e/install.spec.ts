import { devices, expect, test } from '@playwright/test';

/** PWA install invitation: Chromium install event (simulated) and iPhone Safari manual steps. */

test('the install sheet offers to install, and "Later" keeps it closed', async ({ page }) => {
  await page.addInitScript(() => {
    window.addEventListener('load', () => {
      const event = new Event('beforeinstallprompt', { cancelable: true });
      Object.assign(event, {
        prompt: () => {
          (window as unknown as { promptCalls: number }).promptCalls = 1;
          return Promise.resolve();
        },
        userChoice: Promise.resolve({ outcome: 'dismissed' }),
      });
      window.dispatchEvent(event);
    });
  });
  await page.goto('/');
  const sheet = page.getByRole('dialog', { name: 'Installez l’app sur votre téléphone' });
  await expect(sheet).toBeVisible({ timeout: 10_000 });
  await sheet.getByRole('button', { name: 'Installer' }).click();
  expect(
    await page.evaluate(() => (window as unknown as { promptCalls?: number }).promptCalls),
  ).toBe(1);
  // Refused in the browser dialog: not shown again today.
  await expect(sheet).toBeHidden();
  await page.reload();
  await page.waitForTimeout(5_000);
  await expect(sheet).toBeHidden();
});

test.describe('on iPhone Safari', () => {
  test.use({ userAgent: devices['iPhone 13'].userAgent });

  test('the sheet shows the manual steps', async ({ page }) => {
    await page.goto('/vip');
    const sheet = page.getByRole('dialog', { name: 'Installez l’app sur votre téléphone' });
    await expect(sheet).toBeVisible({ timeout: 10_000 });
    await expect(sheet.getByRole('listitem')).toHaveCount(3);
    await sheet.getByRole('button', { name: 'J’ai compris' }).click();
    await expect(sheet).toBeHidden();
    // Back the next day, but not after the 4th day.
    for (const [stored, visible] of [
      ['1:2020-01-01', true],
      ['4:2020-01-01', false],
    ] as const) {
      await page.evaluate((v) => {
        localStorage.setItem('pwa-install-shown', v);
      }, stored);
      await page.reload();
      await page.waitForTimeout(5_000);
      await expect(sheet).toBeVisible({ visible });
    }
  });
});
