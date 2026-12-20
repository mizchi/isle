import { test, expect } from '@playwright/test';

const URL = 'http://127.0.0.1:4285/';
const delay = ms => async route => { await new Promise(r => setTimeout(r, ms)); await route.continue(); };

test('a click before the loader arrives is kept and applied once', async ({ page }) => {
  let loaderArrived = false;
  await page.route('**/assets/index-*.js', async route => { await delay(1500)(route); loaderArrived = true; });
  await page.goto(URL, { waitUntil: 'commit' });
  await page.waitForSelector('button', { state: 'attached' });
  await page.evaluate(() => document.querySelector('button').click());
  expect(loaderArrived).toBe(false);
  await expect(page.locator('output')).toHaveText('43', { timeout: 10_000 });
  await page.waitForTimeout(500);
  await expect(page.locator('output')).toHaveText('43');
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.locator('output')).toHaveText('44');
});

test('clicks while the component module is on its way are applied in order, each once', async ({ page }) => {
  await page.route('**/assets/Resume-*.js', delay(1000));
  await page.goto(URL);
  await page.evaluate(() => { const b = document.querySelector('button'); b.click(); b.click(); b.click(); });
  await expect(page.locator('output')).toHaveText('45', { timeout: 10_000 });
  await page.waitForTimeout(500);
  await expect(page.locator('output')).toHaveText('45');
});
