import { expect, test } from '@playwright/test';

/** M8 (§10): security headers on pages and API, strict CSP that the app actually obeys, CSRF. */

test('pages carry a strict CSP with a fresh nonce and the static security headers', async ({
  request,
}) => {
  const first = await request.get('/');
  const second = await request.get('/');
  const csp = first.headers()['content-security-policy'] ?? '';
  const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
  expect(nonce).toBeTruthy();
  expect(second.headers()['content-security-policy']).not.toContain(`'nonce-${nonce ?? ''}'`);
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("'strict-dynamic'");
  expect(csp).not.toContain('unsafe-inline');
  // Every script the page ships carries the nonce.
  const html = await first.text();
  for (const tag of html.match(/<script\b[^>]*>/g) ?? [])
    expect(tag).toContain(`nonce="${nonce ?? ''}"`);

  const h = first.headers();
  expect(h['strict-transport-security']).toMatch(/max-age=63072000/);
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['x-frame-options']).toBe('DENY');
  expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(h['permissions-policy']).toContain('camera=()');

  const api = await request.get('/api/sections');
  expect(api.headers()['x-content-type-options']).toBe('nosniff');
});

test('the app runs under its CSP without any violation', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (msg) => {
    if (/Content Security Policy|Refused to/i.test(msg.text())) violations.push(msg.text());
  });
  await page.goto('/');
  await page.locator('.section-card').first().click();
  await page.goto('/package');
  await page.goto('/settings');
  await expect(page.locator('h1').first()).toBeVisible();
  await page.waitForTimeout(1_000);
  expect(violations).toEqual([]);
});

test('a mutation without the custom header is refused (CSRF, §10)', async ({
  request,
  baseURL,
}) => {
  const res = await request.post('/api/recover/start', {
    headers: { origin: baseURL ?? '', 'content-type': 'application/json' },
    data: { phone: '+237670000000' },
  });
  expect(res.status()).toBe(403);
  const cross = await request.post('/api/payments', {
    headers: { origin: 'https://evil.example', 'x-requested-with': 'pronostics' },
    data: { phone: '+237670000000', plan: 'weekly' },
  });
  expect(cross.status()).toBe(403);
});
