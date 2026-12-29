import { defineConfig, devices } from '@playwright/test';
import { filled, today } from './tests/e2e/filled';

const port = 4329;

// Without a token the build uses the saved contributions and never asks GitHub.
const env = { GITHUB_TOKEN: '', SITE_CREDLY_URL: '', SITE_WEB3FORMS_KEY: '', SITE_TODAY: today };

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  // The jet game is drawn by the processor here, which takes a while to get going.
  timeout: 120_000,
  expect: { timeout: 15_000 },
  use: { baseURL: `http://localhost:${port}` },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'phone',
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, hasTouch: true },
    },
  ],
  // Playwright starts these one after the other. --ignore-lock keeps each server in the
  // foreground, so that Playwright can stop it.
  webServer: [
    {
      command: `npm run build && npm run preview -- --port ${port} --ignore-lock`,
      url: `http://localhost:${port}`,
      env,
      reuseExistingServer: false,
    },
    {
      // The same site with the certificates link and the contact form.
      command: `npm run build -- --outDir dist-filled && npm run preview -- --outDir dist-filled --port ${new URL(filled.url).port} --ignore-lock`,
      url: filled.url,
      env: { ...env, SITE_CREDLY_URL: filled.credlyUrl, SITE_WEB3FORMS_KEY: filled.web3formsKey },
      reuseExistingServer: false,
    },
  ],
});
