import { test, expect } from '@playwright/test';

/** Safe smoke-test template for a website you own or have permission to test. */
test('homepage responds and renders a main landmark', async ({ page }) => {
  const response = await page.goto('/');
  expect(response, 'The site should return a navigation response').not.toBeNull();
  expect(response!.status()).toBeLessThan(400);
  await expect(page.locator('body')).toBeVisible();
  await expect(page.locator('main').first()).toBeVisible();
});

test('page does not overflow horizontally on desktop', async ({ page }) => {
  await page.goto('/');
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport + 2);
});
