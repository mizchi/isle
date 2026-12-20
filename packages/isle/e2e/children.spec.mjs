import { test, expect } from '@playwright/test';

const URL = 'http://127.0.0.1:4293/';
const delay = ms => async route => { await new Promise(r => setTimeout(r, ms)); await route.continue(); };
function scripts(page) {
  const seen = [];
  page.on('response', async response => {
    if (response.request().resourceType() === 'script') seen.push({ url: response.url(), body: await response.text() });
  });
  return seen;
}

test('markup passed as children updates as part of the parent; a client child keeps static children', async ({ page }) => {
  const loaded = scripts(page);
  await page.goto(URL);
  const [fixed, titled] = [page.locator('section.frame').nth(0), page.locator('section.frame').nth(1)];
  const heading = await fixed.locator('h2').elementHandle();
  await expect(fixed.locator('h2')).toHaveCSS('font-size', '18px');
  // The parent's scoped <style> among the children styles the parent's markup inside the frame.
  await expect(fixed.locator('div.row')).toHaveCSS('display', 'grid');
  await expect(fixed.locator('output')).toHaveText('0');
  for (let i = 0; i < 3; i++) await fixed.getByRole('button', { name: 'Add' }).click();
  await expect(fixed.locator('output')).toHaveText('3');
  // The frame around the parent's markup was not re-rendered: only the parent's text changed.
  expect(await heading.evaluate(el => el.isConnected)).toBe(true);
  // A frame whose props read the parent's track is re-rendered with its children, in the browser, from Frame.tsrx.
  await expect(titled.locator('h2')).toHaveText('Many clicks');
  await expect(titled.locator('p.clicks')).toHaveText('3 clicks');

  const toggle = page.locator('div.toggle');
  await expect(toggle.locator('p.state')).toHaveText('Closed');
  await toggle.getByRole('button', { name: 'Details' }).click();
  await expect(toggle.locator('p.state')).toHaveText('Open');
  await expect(toggle.getByRole('button', { name: 'Details' })).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle.locator('p.static')).toHaveText('Markup from Page, static inside Toggle.');
  await expect(toggle.locator('p.hint')).toHaveText('Toggle labelled Details');
  await expect(fixed.locator('output')).toHaveText('3');

  expect(await page.evaluate(() => globalThis.__isleSetupRuns)).toBeUndefined();
  expect(loaded.filter(s => s.body.includes('__isleSetupRuns') || s.body.includes('Toggle labelled'))).toEqual([]);
});

test('clicks on the parent\'s button inside a child, before the loader and the modules arrive, are applied once each', async ({ page }) => {
  let loaderArrived = false;
  await page.route('**/assets/index-*.js', async route => { await delay(1500)(route); loaderArrived = true; });
  await page.route('**/assets/Page-*.js', delay(800));
  await page.goto(URL, { waitUntil: 'commit' });
  await page.waitForSelector('section.frame button', { state: 'attached' });
  await page.evaluate(() => { const b = document.querySelector('section.frame button'); b.click(); b.click(); });
  expect(loaderArrived).toBe(false);
  const output = page.locator('section.frame output');
  await expect(output).toHaveText('2', { timeout: 10_000 });
  await page.waitForTimeout(500);
  await expect(output).toHaveText('2');
  await expect(page.locator('p.clicks')).toHaveText('2 clicks');
});
