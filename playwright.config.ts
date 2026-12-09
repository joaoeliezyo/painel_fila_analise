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
      DATABASE_PATH: process.env.E2E_DATABASE_PATH || join(tmpdir(), `sigfacil-e2e-${Date.now()}.sqlite`),
      PORT: String(port),
    },
  },
});
