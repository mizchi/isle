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
  expect(scripts.filter(s => s.includes('subscribers'))).toEqual([]);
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

test('the inputs ask for what the action checks: its field\'s constraints are their attributes', async ({ page }) => {
  await page.goto(URL);
  const email = page.getByLabel('Email');
  await expect(email).toHaveAttribute('required', '');
  await expect(email).toHaveAttribute('minlength', '3');
  await expect(email).toHaveAttribute('maxlength', '120');
  // The browser keeps a longer value from being typed.
  await email.pressSequentially(`${'a'.repeat(118)}@b.example`);
  expect((await email.inputValue()).length).toBe(120);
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

test('without JavaScript, an input the server refuses gets a page that says what to fix and links back', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  // The browser asks for what the server checks (the input takes the field's constraints), so the post is changed on
  // its way, as a client that skips the browser's checks would send it: an email too long for maxLength 120.
  await page.route('**/__isle/action/**', route => route.continue({ postData: new URLSearchParams({ email: `${'a'.repeat(130)}@b.example` }).toString() }));
  await page.goto(URL);
  await page.getByLabel('Email').fill('k@l.example');
  const [response] = await Promise.all([page.waitForResponse(r => r.url().includes('/__isle/action/')), page.getByRole('button', { name: 'Subscribe' }).click()]);
  expect(response.status()).toBe(422);
  await expect(page.getByRole('heading', { name: 'Check the form' })).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveText(['Email: must be at most 120 characters']);
  await page.getByRole('link', { name: 'Back to the form' }).click();
  await expect(page).toHaveURL(URL);
  await expect(page.getByRole('button', { name: 'Subscribe' })).toBeVisible();
  await context.close();
});

test('a form is sent with the values it had when submitted, though the handler\'s module arrives after an edit', async ({ page }) => {
  await page.goto(URL);
  // The handler's module is fetched on the first submit; it is held until the input has been changed.
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/*.js', async route => { await held; await route.continue(); });
  const email = page.getByLabel('Email');
  await email.fill('first@b.example');
  await page.getByRole('button', { name: 'Subscribe' }).click();
  await email.fill('second@b.example');
  release();
  await expect(page.locator('output')).toHaveText(/^Subscribed first@b\.example /);
});

test('a form submitted before the loader arrives is sent with the values it had then', async ({ page }) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/*.js', async route => { await held; await route.continue(); });
  // The module scripts are held, so the page is used as soon as its HTML is there: the inline capture queues the submit.
  await page.goto(URL, { waitUntil: 'commit' });
  const email = page.getByLabel('Email');
  await email.fill('early@b.example');
  await page.getByRole('button', { name: 'Subscribe' }).click();
  await email.fill('late@b.example');
  expect(await page.evaluate(() => globalThis.$isle?.q.length)).toBe(1);
  release();
  await expect(page.locator('output')).toHaveText(/^Subscribed early@b\.example /);
});

test('the action refuses what only it can check, an email already subscribed, as it refuses a bad field', async ({ page }) => {
  await page.goto(URL);
  const email = page.getByLabel('Email');
  await email.fill('twice@b.example');
  await page.getByRole('button', { name: 'Subscribe' }).click();
  await expect(page.locator('output')).toHaveText(/^Subscribed twice@b\.example /);
  await page.getByRole('button', { name: 'Subscribe' }).click();
  await expect(page.locator('output')).toHaveText('Check: email taken');
});

test('a group of checkboxes with one name reaches the action as a list of the checked values', async ({ page }) => {
  await page.goto(URL);
  await page.getByLabel('Email').fill('topics@b.example');
  await page.getByLabel('CSS').check();
  await page.getByLabel('JavaScript').check();
  await page.getByRole('button', { name: 'Subscribe' }).click();
  await expect(page.locator('output')).toHaveText(/^Subscribed topics@b\.example \(#\d+\) on css, js$/);
});
