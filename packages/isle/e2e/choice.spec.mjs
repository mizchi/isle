import { test, expect } from '@playwright/test';

test('@switch follows its value and @try falls back to @catch when rendering throws in the browser', async ({ page }) => {
  await page.goto('http://127.0.0.1:4289/');
  const p = page.locator('section > p');
  await expect(p).toHaveText('first');
  await page.getByRole('button', { name: 'next' }).click();
  await expect(p).toHaveText('second');
  await page.getByRole('button', { name: 'next' }).click();
  await expect(p).toHaveText('other');

  await expect(page.locator('output')).toHaveText('2');
  await page.getByRole('button', { name: 'toggle' }).click();
  await expect(page.locator('output.error')).toHaveText('not a number: x');
  await page.getByRole('button', { name: 'toggle' }).click();
  await expect(page.locator('output')).toHaveText('2');
  await expect(page.locator('output')).not.toHaveClass('error');
});
