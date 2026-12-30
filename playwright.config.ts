import { defineConfig } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const port = Number(process.env.E2E_PORT || 3002);
const baseURL = `http://127.0.0.1:${port}`;
const nodeExecutable = `'${process.execPath.replace(/'/g, "'\\''")}'`;

export default defineConfig({
  testDir: 'tests/browser',
  outputDir: 'test-results',
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  use: {
    baseURL,
    headless: true,
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : {},
    serviceWorkers: 'allow',
  },
  webServer: {
    command: `${nodeExecutable} --import tsx src/server/index.ts`,
    url: `${baseURL}/api/queue`,
    reuseExistingServer: false,
    env: {
      SIGFACIL_PROFILE: 'demo',
      PANEL_CONFIG_FILE: process.env.E2E_PANEL_CONFIG_FILE || 'tests/fixtures/painel.settings.json',
      PANEL_KEY_FILE: process.env.E2E_KEY_FILE || join(tmpdir(),`sigfacil-e2e-key-${Date.now()}.key`),
      SIGFACIL_CREDENTIALS_FILE: join(tmpdir(),'sigfacil-e2e-no-legacy-credentials.json'),
      DATABASE_PATH: process.env.E2E_DATABASE_PATH || join(tmpdir(), `sigfacil-e2e-${Date.now()}.sqlite`),
      PORT: String(port),
    },
  },
});
