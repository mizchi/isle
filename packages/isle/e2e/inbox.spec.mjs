import { test, expect } from '@playwright/test';

const URL = 'http://127.0.0.1:4295/';

test('the inbox resumes: a filter and a list in a region, with a part from another module re-rendered in the browser', async ({ page }) => {
  await page.goto(URL);
  const toolbar = page.locator('.toolbar'), stat = page.locator('.stat .value'), items = page.locator('li.item');
  await expect(items).toHaveCount(3);
  await expect(stat).toHaveText('2');
  // parts.tsrx's scoped <style> reached the page with Stat.
  await expect(page.locator('.stat .row')).toHaveCSS('display', 'grid');
  const before = await toolbar.boundingBox();

  await items.nth(0).getByRole('button', { name: 'Read' }).click();
  await expect(stat).toHaveText('1');
  await expect(items.nth(0).getByRole('button', { name: 'Read' })).toBeDisabled();

  await page.getByRole('button', { name: 'Unread only' }).click();
  await expect(page.getByRole('button', { name: 'Unread only' })).toHaveAttribute('aria-pressed', 'true');
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText('Chen');

  await items.first().getByRole('button', { name: 'Read' }).click();
  await expect(stat).toHaveText('0');
  await expect(items).toHaveCount(1);
  await expect(items.first()).toHaveText('Nothing to read.');
  // The box the noshift contract names stayed where it was through every state.
  expect(await toolbar.boundingBox()).toEqual(before);
});
