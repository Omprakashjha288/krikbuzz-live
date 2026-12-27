// Playwright E2E test suite for Krikbuzz Live
// Run against a running Docker Compose stack: npx playwright test

const { test, expect } = require('@playwright/test');

const APP_URL = process.env.E2E_BASE_URL || 'http://localhost:3000';

test.describe('Krikbuzz Live E2E', () => {
  test('home page loads and displays matches section', async ({ page }) => {
    await page.goto(APP_URL);
    await expect(page.getByRole('link', { name: /Krikbuzz Live/i }).first()).toBeVisible();
    await expect(page.getByText(/Live Matches/i)).toBeVisible();
  });

  test('navigates to signup and login pages', async ({ page }) => {
    await page.goto(`${APP_URL}/login`);
    await expect(page.getByRole('heading', { name: /Welcome Back/i })).toBeVisible();
    await page.getByRole('link', { name: /Create an account/i }).click();
    await expect(page.getByRole('heading', { name: /Join Krikbuzz Live/i })).toBeVisible();
  });

  test('opens featured match centre tabs when match exists', async ({ page }) => {
    await page.goto(APP_URL);
    const matchLink = page.locator('a[href^="/match/"]').first();
    if (await matchLink.count()) {
      await matchLink.click();
      await expect(page.getByRole('button', { name: 'Scorecard' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Ball-by-Ball' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Predictions' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Chat' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Ask AI' })).toBeVisible();
    }
  });
});

