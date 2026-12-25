import { expect, test } from '@playwright/test';

/**
 * Pictures of known patterns, compared with saved ones. They catch a change
 * to a shader, a colour map or the 3D renderer that the numerical tests
 * can't see. After an intended change, update them with
 * `npm run test:e2e -- --update-snapshots` and look at the new images.
 */

type Fixture = typeof import('./fixtures/render');

const FIXTURE = '/e2e/fixtures/render.ts';
const png = (dataUrl: string) => Buffer.from(dataUrl.split(',')[1], 'base64');

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

test('Schnakenberg spots on the plane', async ({ page }) => {
  const image = await page.evaluate(async (path) => {
    const { renderPlane }: Fixture = await import(/* @vite-ignore */ path);
    return renderPlane('schnakenberg', 'Classic', 6_000);
  }, FIXTURE);
  expect(png(image)).toMatchSnapshot('schnakenberg-classic.png');
});

test('Gray–Scott mitosis on the plane', async ({ page }) => {
  const image = await page.evaluate(async (path) => {
    const { renderPlane }: Fixture = await import(/* @vite-ignore */ path);
    return renderPlane('gray-scott', 'Mitosis', 4_000);
  }, FIXTURE);
  expect(png(image)).toMatchSnapshot('gray-scott-mitosis.png');
});

test('Gray–Scott spots on the cat', async ({ page }) => {
  const image = await page.evaluate(async (path) => {
    const { renderShape }: Fixture = await import(/* @vite-ignore */ path);
    return renderShape('gray-scott', 'Spots', 'cat', 3_000);
  }, FIXTURE);
  expect(png(image)).toMatchSnapshot('gray-scott-cat.png');
});

test('Schnakenberg blobs in the glass cat', async ({ page }) => {
  const image = await page.evaluate(async (path) => {
    const { renderShape }: Fixture = await import(/* @vite-ignore */ path);
    return renderShape('schnakenberg', 'Classic', 'cat', 5_000, 'glass');
  }, FIXTURE);
  expect(png(image)).toMatchSnapshot('schnakenberg-glass-cat.png');
});

test('Gray–Scott in the skin of the glass cat', async ({ page }) => {
  const image = await page.evaluate(async (path) => {
    const { renderShape }: Fixture = await import(/* @vite-ignore */ path);
    return renderShape('gray-scott', 'Spots', 'cat', 3_000, 'glass', 'skin');
  }, FIXTURE);
  expect(png(image)).toMatchSnapshot('gray-scott-skin-cat.png');
});
