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
  // (Sent again, the message goes to Sending… and back to the same text, which is shown again. Sending… is shown
  // before the request goes out, so after the response the text is no longer the first one.)
  await Promise.all([page.waitForResponse(r => r.url().includes('/__isle/action/')), page.getByRole('button', { name: 'Subscribe' }).click()]);
  await expect(page.locator('output')).toHaveText('Check: email minLength, email format');
  await expect(page.getByRole('button', { name: 'Subscribe' })).toBeEnabled();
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

test('a handler\'s writes before an await reach the page while the action is in flight', async ({ page }) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/__isle/action/**', async route => { await held; await route.continue(); });
  await page.goto(URL);
  await page.getByLabel('Email').fill('e@f.example');
  const button = page.getByRole('button', { name: 'Subscribe' });
  await button.click();
  await expect(page.locator('output')).toHaveText('Sending…');
  await expect(button).toBeDisabled();
  release();
  await expect(page.locator('output')).toHaveText(/^Subscribed e@f\.example/);
  await expect(button).toBeEnabled();
});
