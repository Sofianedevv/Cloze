import { defineConfig, devices } from '@playwright/test';

// shortcut: proxy.conf.json targets 8080; with another BACKEND_PORT, start ng serve yourself with a proxy to that port
const backendPort = process.env['BACKEND_PORT'] ?? '8080';

// End-to-end against the real stack: Postgres (docker), backend with OPENAI_API_KEY and JWT_SECRET, Angular dev server.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4200',
    trace: 'retain-on-failure',
  },
  // page.pdf() builds the test contract: Chromium only
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      name: 'backend',
      command: `${process.platform === 'win32' ? 'mvnw.cmd' : './mvnw'} spring-boot:run -Dspring-boot.run.arguments=--server.port=${backendPort}`,
      cwd: '../backend',
      // 401 without a token: the API is up
      url: `http://localhost:${backendPort}/api/contracts`,
      timeout: 180_000,
      reuseExistingServer: true,
    },
    {
      name: 'frontend',
      command: 'npm start',
      url: 'http://localhost:4200',
      timeout: 120_000,
      reuseExistingServer: true,
    },
  ],
});
