import { defineConfig } from '@playwright/test';

const serve = (name, port) => ({
  command: `pnpm exec vite build --config examples/${name}/vite.config.mjs && pnpm exec vite preview --config examples/${name}/vite.config.mjs`,
  url: `http://127.0.0.1:${port}`,
  reuseExistingServer: false,
});

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  use: { browserName: 'chromium', headless: true },
  webServer: [serve('counter', 4281), serve('list', 4283), serve('resume', 4285), serve('nested', 4287), serve('choice', 4289), serve('modules', 4291), serve('children', 4293), serve('inbox', 4295), serve('newsletter', 4299), serve('feed', 4301)],
});
