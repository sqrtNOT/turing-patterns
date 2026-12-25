import { readFileSync } from 'node:fs';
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
  // Three models, each in 2D, in a solid and in a skin.
  await expect(results).toHaveCount(9, { timeout: 90_000 });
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

test('the 3D view switches between see-through and opaque, and between body and skin', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('./#model=gray-scott&dim=3d&shape=sphere&vol=64');
  await expect(page).toHaveURL(/fill=solid&look=glass/);
  await page.getByRole('radio', { name: 'Only the skin' }).click();
  await expect(page.getByText('The inside is empty')).toBeVisible();
  await page.getByRole('radio', { name: 'Opaque' }).click();
  await expect(page).toHaveURL(/fill=skin&look=solid/, { timeout: 30_000 }); // software rendering is slow to respond
  await expect.poll(() => steps(page), { timeout: 60_000 }).toBeGreaterThan(50);
  expect(errors).toEqual([]);
});

test('says when it runs at reduced speed, and where to change that', async ({ page }) => {
  // Software rendering always counts as slow.
  await page.goto('./#model=gray-scott&dim=3d&shape=sphere&vol=64&look=solid');
  await expect(page.getByText('Fewer voxels helps most')).toBeHidden();
  await page.getByRole('button', { name: 'reduced' }).click();
  await expect(page.getByText('Fewer voxels helps most')).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Voxels per side' })).toBeInViewport();
});

test('every formula has valid markup', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('math').first()).toBeAttached();
  // Firefox refuses a subscript with more than a base and an index, for one.
  const broken = await page.evaluate(() => {
    const parts: Record<string, number> = { msub: 2, msup: 2, mfrac: 2, munder: 2, mover: 2, msubsup: 3, munderover: 3 };
    return [...document.querySelectorAll('math *')]
      .filter((el) => el.localName in parts && el.children.length !== parts[el.localName])
      .map((el) => el.outerHTML);
  });
  expect(broken).toEqual([]);
});

test('choosing a preset starts it from scratch', async ({ page }) => {
  await page.goto('./#model=gray-scott');
  await expect.poll(() => steps(page), { timeout: 30_000 }).toBeGreaterThan(2_000);
  await page.getByRole('button', { name: 'Coral' }).click();
  await expect.poll(() => steps(page)).toBeLessThan(2_000);
  await expect(page.getByText('What to expect')).toBeVisible();
});

test("choosing a preset again undoes its experiment", async ({ page }) => {
  await page.goto('./#model=schnakenberg');
  const classic = page.getByRole('button', { name: 'Classic' });
  await classic.click();
  await page.locator('.slider', { hasText: 'Diffusion of v' }).locator('input').fill('0.5');
  await expect(classic).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('modified')).toBeVisible();
  await classic.click();
  await expect(classic).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/Dv=2&/);
});

// In 2D the starting noise is too faint to see, so give the pattern time to grow.
for (const [view, hash, grown] of [
  ['2D', '#model=schnakenberg&grid=128', 4_000],
  ['3D', '#model=gray-scott&dim=3d&shape=sphere&vol=64&look=solid', 100],
] as const) {
  test(`the ${view} view recovers when the browser takes the GPU away`, async ({ page }) => {
    const errors = watchForErrors(page);
    await page.goto(`./${hash}`);
    await expect.poll(() => steps(page), { timeout: 60_000 }).toBeGreaterThan(100);
    await page.locator('.frame canvas').evaluate((canvas: HTMLCanvasElement) => {
      const lose = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
      Object.assign(window, { restore: () => lose.restoreContext() });
      lose.loseContext();
    });
    await expect(page.getByRole('alert')).toContainText('stopped responding');
    const stopped = await steps(page);
    await page.waitForTimeout(500);
    expect(await steps(page)).toBe(stopped);

    await page.evaluate(() => (window as unknown as { restore(): void }).restore());
    await expect(page.getByRole('alert')).toBeHidden();
    await expect.poll(() => steps(page), { timeout: 60_000 }).toBeGreaterThan(grown);
    // The picture is back too: a dead canvas would be a single flat colour.
    const colours = await page.locator('.frame canvas').evaluate(
      (canvas: HTMLCanvasElement) =>
        new Promise<number>((resolve) => {
          const copy = document.createElement('canvas');
          copy.width = copy.height = 64;
          const ctx = copy.getContext('2d')!;
          // A frame callback queued now runs after the app's own render in that frame.
          requestAnimationFrame(() => {
            ctx.drawImage(canvas, 0, 0, 64, 64);
            const px = new Uint32Array(ctx.getImageData(0, 0, 64, 64).data.buffer);
            resolve(new Set(px).size);
          });
        }),
    );
    expect(colours).toBeGreaterThan(10);
    expect(errors).toEqual([]);
  });
}

test('every setting survives a page reload through the URL', async ({ page }) => {
  await page.goto('./#model=gierer-meinhardt');
  await page.getByRole('button', { name: 'Dashes' }).click();
  await expect(page).toHaveURL(/kappa=0\.05/);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Dashes' })).toHaveAttribute('aria-pressed', 'true');
});

test('records the canvas to a video', async ({ page }) => {
  await page.goto('./#model=schnakenberg&grid=128');
  // Let the pattern grow, so the recording has something to show.
  await expect.poll(() => steps(page), { timeout: 60_000 }).toBeGreaterThan(4_000);
  await page.getByRole('button', { name: 'Slow' }).click();
  await expect(page.getByRole('button', { name: 'Slow' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Record video' }).click();
  await expect(page.getByRole('button', { name: /Stop recording \(0:0[1-9]\)/ })).toBeVisible({ timeout: 10_000 });
  const [video] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Stop recording/ }).click()]);
  expect(video.suggestedFilename()).toMatch(/^turing-schnakenberg-2d-\d+\.(webm|mp4)$/);
  // Its size depends on how many frames the machine managed, so play it instead and look for the pattern.
  const file = readFileSync(await video.path()).toString('base64');
  const colours = await page.evaluate(async (data) => {
    const player = document.createElement('video');
    player.muted = true;
    player.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]));
    await new Promise((resolve, reject) => {
      player.requestVideoFrameCallback(resolve); // a frame is ready to be copied
      player.onerror = () => reject(new Error(player.error?.message ?? 'The video does not play'));
      player.play().catch(reject);
    });
    const copy = document.createElement('canvas');
    copy.width = copy.height = 64;
    const ctx = copy.getContext('2d')!;
    ctx.drawImage(player, 0, 0, 64, 64);
    return new Set(new Uint32Array(ctx.getImageData(0, 0, 64, 64).data.buffer)).size;
  }, file);
  expect(colours).toBeGreaterThan(10);
});

test("a preset's experiment opens the panel with its control", async ({ page }) => {
  await page.goto('./#model=gray-scott');
  const simulation = page.locator('details', { hasText: 'Speed, time step' });
  await expect(simulation).not.toHaveAttribute('open');
  await page.getByRole('button', { name: 'Labyrinth' }).click();
  await expect(simulation).toHaveAttribute('open', '');
  await expect(page.locator('.spotlit')).toContainText('Laplacian stencil');
});

test('the tour takes a first visit from spots to the cat', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  const tour = page.getByRole('region', { name: 'Tour' });
  await tour.getByRole('button', { name: 'Start the tour' }).click();
  await expect(tour).toContainText('Watch spots form');
  await tour.getByRole('button', { name: 'Next' }).click();

  const task = tour.locator('.task');
  await expect(task).not.toHaveClass(/done/);
  await page.locator('.slider', { hasText: 'Diffusion of v' }).locator('input').fill('0.5');
  await expect(task).toHaveClass(/done/);
  await tour.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(task).toHaveClass(/done/);
  await tour.getByRole('button', { name: 'Next' }).click();

  await expect(page).toHaveURL(/shape=cat/);
  await tour.getByRole('button', { name: 'Finish' }).click();
  await expect(tour).toBeHidden();
  // Once finished, a later visit isn't invited again.
  await page.goto('./');
  await expect(page.getByText('New here?')).toBeHidden();
  expect(errors).toEqual([]);
});

/** A closed unit cube, in the given format. */
const CUBE_VERTICES = [
  [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0],
  [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1],
];
const CUBE_FACES = [
  [0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 4, 7, 3],
];
const cubeObj = () =>
  [...CUBE_VERTICES.map((v) => `v ${v.join(' ')}`), ...CUBE_FACES.map((f) => `f ${f.map((i) => i + 1).join(' ')}`)].join('\n');
const cubePly = () =>
  [
    'ply',
    'format ascii 1.0',
    `element vertex ${CUBE_VERTICES.length}`,
    'property float x',
    'property float y',
    'property float z',
    `element face ${CUBE_FACES.length}`,
    'property list uchar int vertex_indices',
    'end_header',
    ...CUBE_VERTICES.map((v) => v.join(' ')),
    ...CUBE_FACES.map((f) => `${f.length} ${f.join(' ')}`),
  ].join('\n');

test('a 3D model dropped on the view becomes the domain', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('./#model=schnakenberg&vol=64&look=solid');
  await page.evaluate((obj) => {
    const data = new DataTransfer();
    data.items.add(new File([obj], 'cube.obj'));
    const stage = document.querySelector('.stage')!;
    stage.dispatchEvent(new DragEvent('dragenter', { dataTransfer: data, bubbles: true }));
    return new Promise<void>((resolve) =>
      requestAnimationFrame(() => {
        document.querySelector('.drop')!.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true }));
        resolve();
      }),
    );
  }, cubeObj());
  await expect(page).toHaveURL(/dim=3d.*shape=mesh/);
  await expect(page.getByText('cube.obj')).toBeVisible();
  await expect(page.getByText('12 triangles')).toBeVisible();
  await expect.poll(() => steps(page), { timeout: 60_000 }).toBeGreaterThan(100);
  expect(errors).toEqual([]);
});

test('the file picker opens PLY and explains files it cannot read', async ({ page }) => {
  await page.goto('./#model=schnakenberg&dim=3d&vol=64&look=solid');
  const picker = page.locator('#mesh-upload');
  await picker.setInputFiles({ name: 'cube.ply', mimeType: 'text/plain', buffer: Buffer.from(cubePly()) });
  await expect(page).toHaveURL(/shape=mesh/);
  await expect(page.getByText('cube.ply')).toBeVisible();
  await picker.setInputFiles({ name: 'cube.fbx', mimeType: 'application/octet-stream', buffer: Buffer.from('x') });
  await expect(page.getByRole('alert')).toContainText("isn't a 3D model this can read");
});
