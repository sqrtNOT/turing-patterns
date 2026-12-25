import { defineConfig, devices } from '@playwright/test';

const PORT = 4174;
const CI = !!process.env.CI;

/**
 * Browser tests: the app in headless Chromium, drawing with SwiftShader (a
 * CPU implementation of the GPU), so they run the same on a CI machine with
 * no graphics card as on a laptop.
 */
export default defineConfig({
  testDir: 'e2e',
  // SwiftShader is slow and the GPU self-test is heavy: one test at a time.
  workers: 1,
  timeout: 120_000,
  forbidOnly: CI,
  // 'github' puts failures on the run's page, readable without signing in.
  reporter: CI ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  expect: {
    // Rendered patterns are compared with a little room for rounding.
    toMatchSnapshot: { maxDiffPixelRatio: 0.002, threshold: 0.1 },
  },
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://localhost:${PORT}/`,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    launchOptions: {
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
  // The dev server, because the render fixture imports the app's modules directly.
  webServer: {
    // A separate server from `npm run dev`, which may be running too.
    command: `npx vite --port ${PORT} --strictPort --bypass-lock`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !CI,
  },
});
