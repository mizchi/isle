import { test, expect } from '@playwright/test';

const URL = 'http://127.0.0.1:4299/';

test('a handler calls the server action: its result updates the page, which is not reloaded', async ({ page }) => {
  const scripts = [];
  page.on('response', async r => { if (r.request().resourceType() === 'script') scripts.push(await r.text()); });
  await page.goto(URL);
  await page.evaluate(() => { globalThis.__stayed = true; });
  await page.getByLabel('Email').fill('a@b.example');
  await page.getByRole('button', { name: 'Subscribe' }).click();
  await expect(page.locator('output')).toHaveText(/^Subscribed a@b\.example \(#\d+\)$/);
  expect(await page.evaluate(() => globalThis.__stayed)).toBe(true);
  // The action's module stayed on the server: no script the page loaded carries its text.
  expect(scripts.length).toBeGreaterThan(0);
  expect(scripts.filter(s => s.includes('SERVER-ONLY-NEWSLETTER') || s.includes('subscribers'))).toEqual([]);
});

test('the server checks the input itself: one the browser did not validate is refused by field and code', async ({ page }) => {
  await page.goto(URL);
  await page.locator('form').evaluate(form => { form.noValidate = true; });
  await page.getByLabel('Email').fill('ab');
  await page.getByRole('button', { name: 'Subscribe' }).click();
  await expect(page.locator('output')).toHaveText('Check: email minLength, email format');
});

test('without JavaScript the form posts to the action and the server sends the page back', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  const posts = [];
  page.on('response', r => { if (r.url().includes('/__isle/action/')) posts.push(r.status()); });
  await page.goto(URL);
  await page.getByLabel('Email').fill('c@d.example');
  await Promise.all([page.waitForURL(URL), page.getByRole('button', { name: 'Subscribe' }).click()]);
  expect(posts).toEqual([303]);
  await expect(page.getByRole('button', { name: 'Subscribe' })).toBeVisible();
  await context.close();
});
