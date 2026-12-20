import { test, expect } from '@playwright/test';

test('client children of a static parent resume one by one; a static child follows a client parent', async ({ page }) => {
  await page.goto('http://127.0.0.1:4287/');
  const [a, b] = [page.locator('main main button').nth(0), page.locator('main main button').nth(1)];
  await expect(a).toHaveText('5');
  await expect(b).toHaveText('15');
  await a.click();
  await a.click();
  await b.click();
  await expect(a).toHaveText('7');
  await expect(b).toHaveText('16');
  await expect(page.locator('main main output.value')).toHaveText('5');

  const value = page.locator('[data-isle^="Parent"] output.value');
  await expect(value).toHaveText('3');
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(value).toHaveText('4');
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(value).toHaveText('5');
  await expect(a).toHaveText('7');
});

test('a client child inside a client parent: each updates only its own text, though both use marker 0', async ({ page }) => {
  await page.goto('http://127.0.0.1:4287/');
  const host = page.locator('section.host > button:not([data-isle])');
  const child = page.locator('section.host [data-isle^="Counter"]');
  await expect(host).toHaveText('0');
  await expect(child).toHaveText('100');
  await host.click();
  await expect(host).toHaveText('1');
  await expect(child).toHaveText('100');
  await child.click();
  await expect(child).toHaveText('101');
  await expect(host).toHaveText('1');
  await host.click();
  await expect(host).toHaveText('2');
  await expect(child).toHaveText('101');
});
