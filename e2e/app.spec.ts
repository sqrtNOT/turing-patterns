import { statSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/** Fails the test on any uncaught error or console error in the page. */
function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

const steps = (page: Page) =>
  page
    .locator('.stats div', { hasText: 'steps' })
    .locator('dd')
    .innerText()
    .then((text) => Number(text.replace(/\D/g, '')));

test('opens and runs the simulation', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Turing Patterns' })).toBeVisible();
  await expect.poll(() => steps(page), { timeout: 30_000 }).toBeGreaterThan(200);
  expect(errors).toEqual([]);
});

test('the GPU shaders agree with the CPU reference', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await page.getByRole('button', { name: 'Verify GPU against CPU reference' }).click();
  const results = page.locator('.selftest span');
  // Three models, each in 2D and in 3D.
  await expect(results).toHaveCount(6, { timeout: 90_000 });
  for (const result of await results.all()) {
    await expect(result).toHaveClass(/pass/);
  }
  expect(errors).toEqual([]);
});

test('runs a model inside the cat', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('./#model=gray-scott&dim=3d&shape=cat&vol=64');
  await expect(page.getByRole('radio', { name: '3D shape' })).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => steps(page), { timeout: 60_000 }).toBeGreaterThan(200);
  expect(errors).toEqual([]);
});

test('choosing a preset starts it from scratch', async ({ page }) => {
  await page.goto('./#model=gray-scott');
  await expect.poll(() => steps(page), { timeout: 30_000 }).toBeGreaterThan(2_000);
  await page.getByRole('button', { name: 'Coral' }).click();
  await expect.poll(() => steps(page)).toBeLessThan(2_000);
  await expect(page.getByText('What to expect')).toBeVisible();
});

test('every setting survives a page reload through the URL', async ({ page }) => {
  await page.goto('./#model=gierer-meinhardt');
  await page.getByRole('button', { name: 'Dashes' }).click();
  await expect(page).toHaveURL(/kappa=0\.05/);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Dashes' })).toHaveAttribute('aria-pressed', 'true');
});

test('records the canvas to a video', async ({ page }) => {
  await page.goto('./');
  await expect.poll(() => steps(page), { timeout: 30_000 }).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Slow' }).click();
  await expect(page.getByRole('button', { name: 'Slow' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Record video' }).click();
  await expect(page.getByRole('button', { name: /Stop recording \(0:0[1-9]\)/ })).toBeVisible({ timeout: 10_000 });
  const [video] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Stop recording/ }).click()]);
  expect(video.suggestedFilename()).toMatch(/^turing-schnakenberg-2d-\d+\.(webm|mp4)$/);
  expect(statSync(await video.path()).size).toBeGreaterThan(10_000);
});
