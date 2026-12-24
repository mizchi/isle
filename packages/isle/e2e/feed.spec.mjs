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
  const before = await page.locator('.feed .more').boundingBox();
  release();
  await expect(page.locator('.feed .posts li')).toHaveText(['Layout contracts, checked statically', 'Resuming on the first event', 'Server actions with a schema']);
  await expect(page.locator('.feed .note')).toHaveCount(0);
  expect(await page.locator('.feed .more').boundingBox()).toEqual(before);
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
  await expect(page.locator('.feed .posts li')).toHaveCount(3);
  const before = await page.locator('.feed .more').boundingBox();
  await page.route('**/__isle/action/**', route => { held.push(route); });
  await page.locator('.feed').getByRole('button', { name: 'CSS' }).click();
  await expect(page.locator('.feed .note')).toHaveText('Loading posts…');
  await expect(page.locator('.feed').getByRole('button', { name: 'CSS' })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.locator('.feed .more').boundingBox()).toEqual(before);
  await page.locator('.feed').getByRole('button', { name: 'JavaScript' }).click();
  await expect.poll(() => held.length).toBe(2);
  // The JavaScript read answers first; the CSS read, which it replaced, answers after it and changes nothing.
  await held[1].continue();
  await expect(page.locator('.feed .posts li')).toHaveText(['Resuming on the first event', 'Server actions with a schema']);
  await held[0].continue();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('.feed .posts li')).toHaveText(['Resuming on the first event', 'Server actions with a schema']);
  expect(await page.locator('.feed .more').boundingBox()).toEqual(before);
  // Choosing the topic it shows already reads nothing.
  await page.locator('.feed').getByRole('button', { name: 'JavaScript' }).click();
  await page.waitForTimeout(300);
  expect(held.length).toBe(2);
});

test('data-isle-reload="keep" keeps the posts on the page, aria-busy, while another topic is read', async ({ page }) => {
  const held = [];
  const archive = page.locator('.archive');
  await page.goto(URL);
  await expect(archive.locator('.posts li')).toHaveCount(3);
  const before = await archive.locator('.more').boundingBox();
  await page.route('**/__isle/action/**', route => { held.push(route); });
  await archive.getByRole('button', { name: 'CSS' }).click();
  await expect.poll(() => held.length).toBe(1);
  await expect(archive.locator('.slot')).toHaveAttribute('aria-busy', 'true');
  // The previous result stays, @pending does not come back.
  await expect(archive.locator('.posts li')).toHaveCount(3);
  await expect(archive.locator('.note')).toHaveCount(0);
  await archive.getByRole('button', { name: 'JavaScript' }).click();
  await expect.poll(() => held.length).toBe(2);
  // The replaced read ends first: it changes nothing, and the list stays busy until the last read ends.
  await held[0].continue();
  await page.waitForTimeout(300);
  await expect(archive.locator('.posts li')).toHaveCount(3);
  await expect(archive.locator('.slot')).toHaveAttribute('aria-busy', 'true');
  await held[1].continue();
  await expect(archive.locator('.posts li')).toHaveText(['Resuming on the first event', 'Server actions with a schema']);
  await expect(archive.locator('.slot')).not.toHaveAttribute('aria-busy', /.*/);
  expect(await archive.locator('.more').boundingBox()).toEqual(before);
});

test('data-isle-load="visible" reads nothing until the list is seen, then reads it with the state as it is then', async ({ page }) => {
  const reads = [];
  page.on('request', request => { if (request.url().includes('/__isle/action/')) reads.push(request.postData() ?? ''); });
  const later = page.locator('.later');
  await page.goto(URL);
  // Feed and Archive read when the page loads; Later's list is below the fold.
  await expect(page.locator('.feed .posts li')).toHaveCount(3);
  await expect(page.locator('.archive .posts li')).toHaveCount(3);
  await page.waitForTimeout(300);
  expect(reads.length).toBe(2);
  await expect(later.locator('.note')).toHaveText('Loading posts…');
  // A choice before it is seen reads nothing yet.
  await later.getByRole('button', { name: 'CSS' }).click();
  await expect(later.getByRole('button', { name: 'CSS' })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(300);
  expect(reads.length).toBe(2);
  await later.locator('.slot').scrollIntoViewIfNeeded();
  await expect(later.locator('.posts li')).toHaveText(['Layout contracts, checked statically']);
  expect(reads.length).toBe(3);
  expect(reads[2]).toContain('css');
});
