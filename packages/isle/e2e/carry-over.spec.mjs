import { test, expect } from '@playwright/test';

const URL = 'http://127.0.0.1:4285/';

test('the browser continues from the value the server rendered, not from its own initial value', async ({ page }) => {
  await page.goto(URL);
  await expect(page.locator('output')).toHaveText('42');
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.locator('output')).toHaveText('43');
  // The setup never ran in the browser: had it, the state would have started from 0.
  expect(await page.evaluate(() => typeof window)).toBe('object');
});
