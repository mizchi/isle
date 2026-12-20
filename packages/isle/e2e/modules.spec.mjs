import { test, expect } from '@playwright/test';

const URL = 'http://127.0.0.1:4291/';
const delay = ms => async route => { await new Promise(r => setTimeout(r, ms)); await route.continue(); };
function scripts(page) {
  const seen = [];
  page.on('response', async response => {
    if (response.request().resourceType() === 'script') seen.push({ url: response.url(), body: await response.text() });
  });
  return seen;
}

test('components imported from other modules render on the server and resume in the browser', async ({ page }) => {
  const loaded = scripts(page);
  await page.goto(URL);
  // Card.tsrx's scoped <style> reached the page with Card, and so did Counter.tsrx's.
  await expect(page.locator('article.card h2')).toHaveText('Static card');
  await expect(page.locator('article.card h2')).toHaveCSS('font-size', '20px');
  const [a, b] = [page.locator('div.counter').nth(0), page.locator('div.counter').nth(1)];
  await expect(a.locator('output')).toHaveCSS('font-weight', '700');
  await expect(a.locator('p')).toHaveText('Counter from 5');

  await a.getByRole('button', { name: 'Add' }).click();
  await a.getByRole('button', { name: 'Add' }).click();
  await b.getByRole('button', { name: 'Add' }).click();
  await expect(a.locator('output')).toHaveText('7');
  await expect(b.locator('output')).toHaveText('16');

  // Panel (Page.tsrx) re-renders Badge (Card.tsrx) in the browser.
  await expect(page.locator('p.badge')).toHaveText('Level 1');
  await page.getByRole('button', { name: 'Raise' }).click();
  await expect(page.locator('p.badge')).toHaveText('Level 2');
  await expect(a.locator('output')).toHaveText('7');

  expect(await page.evaluate(() => globalThis.__isleSetupRuns)).toBeUndefined();
  expect(loaded.filter(s => s.body.includes('__isleSetupRuns') || s.body.includes('Counter from'))).toEqual([]);
  // Card is static: no module of it but Badge's pure one reaches the browser, and that one only once Panel needs it.
  expect(loaded.filter(s => s.body.includes('Rendered on the server'))).toEqual([]);
});

test('a click on an imported component before the loader and its module arrive is applied once', async ({ page }) => {
  let loaderArrived = false;
  await page.route('**/assets/index-*.js', async route => { await delay(1500)(route); loaderArrived = true; });
  await page.route('**/assets/Counter-*.js', delay(800));
  await page.goto(URL, { waitUntil: 'commit' });
  await page.waitForSelector('div.counter button', { state: 'attached' });
  await page.evaluate(() => { const b = document.querySelector('div.counter button'); b.click(); b.click(); });
  expect(loaderArrived).toBe(false);
  const output = page.locator('div.counter output').first();
  await expect(output).toHaveText('7', { timeout: 10_000 });
  await page.waitForTimeout(500);
  await expect(output).toHaveText('7');
  await expect(page.locator('div.counter output').nth(1)).toHaveText('15');
});
