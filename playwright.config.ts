import { defineConfig, devices } from '@playwright/test'

const API_PORT = 8791

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://localhost:4173' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Tests laufen gegen den Produktions-Build, wie er später ausgeliefert wird, und gegen die echte API
  // mit einer leeren Datenbank im Speicher. Die Vorschau reicht `/api` an sie durch.
  webServer: [
    {
      command: 'npm run build:server && node --disable-warning=ExperimentalWarning dist-server/server.js',
      url: `http://localhost:${API_PORT}/api/health`,
      env: { PORT: String(API_PORT), TYP0_DB: ':memory:', TYP0_DISABLE_RATE_LIMIT: '1' },
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'npm run build && npm run preview -- --port 4173 --strictPort',
      url: 'http://localhost:4173',
      env: { TYP0_API: `http://localhost:${API_PORT}` },
      reuseExistingServer: !process.env.CI,
    },
  ],
})
