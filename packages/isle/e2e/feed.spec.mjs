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

test('choosing a topic shows @pending again and reads the posts of that topic; an earlier read that ends later is dropped', async ({ page }) => {
  const held = [];
  await page.goto(URL);
  await expect(page.locator('.posts li')).toHaveCount(3);
  const before = await page.locator('.more').boundingBox();
  await page.route('**/__isle/action/**', route => { held.push(route); });
  await page.getByRole('button', { name: 'CSS' }).click();
  await expect(page.locator('.feed .note')).toHaveText('Loading posts…');
  await expect(page.getByRole('button', { name: 'CSS' })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.locator('.more').boundingBox()).toEqual(before);
  await page.getByRole('button', { name: 'JavaScript' }).click();
  await expect.poll(() => held.length).toBe(2);
  // The JavaScript read answers first; the CSS read, which it replaced, answers after it and changes nothing.
  await held[1].continue();
  await expect(page.locator('.posts li')).toHaveText(['Resuming on the first event', 'Server actions with a schema']);
  await held[0].continue();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('.posts li')).toHaveText(['Resuming on the first event', 'Server actions with a schema']);
  expect(await page.locator('.more').boundingBox()).toEqual(before);
  // Choosing the topic it shows already reads nothing.
  await page.getByRole('button', { name: 'JavaScript' }).click();
  await page.waitForTimeout(300);
  expect(held.length).toBe(2);
});
