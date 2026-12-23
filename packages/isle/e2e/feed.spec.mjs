import { test, expect } from '@playwright/test';

const URL = 'http://127.0.0.1:4301/';

test('the page has the @pending text in the place of the posts, which the browser reads when the page loads, and what follows stays put', async ({ page }) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/__isle/action/**', async route => { await held; await route.continue(); });
  const html = await (await page.request.get(URL)).text();
  expect(html).toContain('Loading posts…');
  expect(html).not.toContain('Layout contracts');
  await page.goto(URL);
  await expect(page.locator('.feed .note')).toHaveText('Loading posts…');
  const before = await page.locator('.more').boundingBox();
  release();
  await expect(page.locator('.posts li')).toHaveText(['Layout contracts, checked statically', 'Resuming on the first event', 'Server actions with a schema']);
  await expect(page.locator('.feed .note')).toHaveCount(0);
  expect(await page.locator('.more').boundingBox()).toEqual(before);
});

test('a result that is not ok renders as the block says, and a block that throws renders @catch', async ({ page }) => {
  await page.route('**/__isle/action/**', route => route.abort());
  await page.goto(URL);
  await expect(page.locator('.feed .note')).toHaveText('Could not load the posts.');
  await page.unroute('**/__isle/action/**');
  // A response the stub cannot read (JSON it does not parse) throws in the block.
  await page.route('**/__isle/action/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{' }));
  await page.reload();
  await expect(page.locator('.feed .note')).toHaveText('Could not read the posts.');
});
