import { test, expect } from '@playwright/test';

/** Records every script the page fetches, with its body, so a test can say what reached the browser. */
function scripts(page) {
  const seen = [];
  page.on('response', async response => {
    if (response.request().resourceType() === 'script') seen.push({ url: response.url(), body: await response.text() });
  });
  return seen;
}

test('a counter resumes on its first click without running its setup in the browser', async ({ page }) => {
  const loaded = scripts(page);
  await page.goto('http://127.0.0.1:4281/');
  const [first, second] = [page.locator('section.counter').nth(0), page.locator('section.counter').nth(1)];
  await expect(first.locator('output')).toHaveText('37 / 74');
  await expect(first.getByRole('button', { name: 'Reset' })).toBeDisabled();
  expect(loaded.map(s => new URL(s.url).pathname).filter(p => p.includes('/assets/Counter'))).toEqual([]);

  const heading = await first.locator('h2').elementHandle();
  const output = await first.locator('output').elementHandle();
  await first.getByRole('button', { name: 'Increment' }).click();
  await expect(first.locator('output')).toHaveText('38 / 76');
  await expect(first.getByRole('button', { name: 'Reset' })).toBeEnabled();
  await expect(second.locator('output')).toHaveText('5 / 10');
  await first.getByRole('button', { name: 'Increment' }).click();
  await expect(first.locator('output')).toHaveText('39 / 78');
  await first.getByRole('button', { name: 'Reset' }).click();
  await expect(first.locator('output')).toHaveText('37 / 74');
  await expect(first.getByRole('button', { name: 'Reset' })).toBeDisabled();
  await second.getByRole('button', { name: 'Increment' }).click();
  await expect(second.locator('output')).toHaveText('6 / 12');

  // The update replaced text, not elements; the setup's call never reached the browser and never ran there.
  expect(await heading.evaluate(el => el.isConnected)).toBe(true);
  expect(await output.evaluate(el => el.isConnected)).toBe(true);
  expect(await page.evaluate(() => globalThis.__isleSetupRuns)).toBeUndefined();
  expect(loaded.filter(s => s.body.includes('__isleSetupRuns') || s.body.includes('Counter from'))).toEqual([]);
});

test('a list resumes: @if shows its branch, @for keeps the rows whose HTML is unchanged', async ({ page }) => {
  await page.goto('http://127.0.0.1:4283/');
  const rows = page.locator('ul > li');
  await expect(rows).toHaveText(['1. Read the ADR Remove', '2. Write a test Remove', '3. Ship the core Remove']);
  await expect(page.locator('p.hint')).toHaveCount(0);

  await page.getByRole('button', { name: 'Show hint' }).click();
  await expect(page.locator('p.hint')).toHaveText('Remove a row with its button.');
  await expect(page.getByRole('button', { name: 'Hide hint' })).toBeVisible();

  const kept = await rows.nth(0).elementHandle();
  await rows.nth(2).getByRole('button', { name: 'Remove' }).click();
  await expect(rows).toHaveText(['1. Read the ADR Remove', '2. Write a test Remove']);
  expect(await kept.evaluate(el => el.isConnected)).toBe(true);

  await page.getByRole('button', { name: 'Add' }).click();
  await expect(rows).toHaveText(['1. Read the ADR Remove', '2. Write a test Remove', '3. Item 4 Remove']);
  expect(await kept.evaluate(el => el.isConnected)).toBe(true);

  // A handler that changes the array in place, writing no track, is shown too.
  await page.getByRole('button', { name: 'Reverse' }).click();
  await expect(rows).toHaveText(['1. Item 4 Remove', '2. Write a test Remove', '3. Read the ADR Remove']);
  await page.getByRole('button', { name: 'Reverse' }).click();
  await expect(rows).toHaveText(['1. Read the ADR Remove', '2. Write a test Remove', '3. Item 4 Remove']);

  // Control: a row whose number changes is rebuilt, so the identity checks above are not vacuous.
  const renumbered = await rows.nth(1).elementHandle();
  await rows.nth(0).getByRole('button', { name: 'Remove' }).click();
  await expect(rows).toHaveText(['1. Write a test Remove', '2. Item 4 Remove']);
  expect(await renumbered.evaluate(el => el.isConnected)).toBe(false);
  for (let i = 0; i < 2; i++) await rows.nth(0).getByRole('button', { name: 'Remove' }).click();
  await expect(rows).toHaveText(['No items']);

  await page.getByRole('button', { name: 'Hide hint' }).click();
  await expect(page.locator('p.hint')).toHaveCount(0);
  // The scoped style reached the rows.
  expect(await page.locator('ul > li').first().evaluate(el => getComputedStyle(el).display)).toBe('grid');
});
