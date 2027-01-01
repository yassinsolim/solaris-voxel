import { defineConfig } from '@playwright/test';

// CI machines have no GPU and fall back to SwiftShader; `GPU=1` uses the real one.
const gpu = process.env.GPU === '1';

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: gpu ? 60_000 : 180_000,
  expect: { timeout: gpu ? 15_000 : 45_000 },
  use: {
    baseURL: 'http://localhost:4187',
    actionTimeout: 30_000,
    // Wide enough for the full settings panel; narrow windows fold it away.
    viewport: gpu ? { width: 1600, height: 900 } : { width: 960, height: 600 },
    launchOptions: {
      args: gpu
        ? ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
  webServer: { command: 'npm run preview', url: 'http://localhost:4187', reuseExistingServer: false },
});
