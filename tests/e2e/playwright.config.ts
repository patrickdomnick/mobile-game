import { defineConfig } from '@playwright/test';

// On Linux (GitHub CI, cloud containers, GPU-less boxes) WebGPU runs on SwiftShader's
// Vulkan ICD. The canvas swap chain must be composited through ANGLE on that same Vulkan
// device: with ANGLE on its GL SwiftShader backend Chromium can't create the WebGPU
// swap-chain shared image, the device is destroyed on the first submit and every
// queue.onSubmittedWorkDone()/mapAsync rejects with "A valid external Instance reference
// no longer exists". Other platforms keep the original flags (Dawn uses Metal/D3D there).
const angleBackend = process.platform === 'linux' ? 'vulkan' : 'swiftshader';

export default defineConfig({
  testDir: '.',
  timeout: 480_000,
  retries: 0,
  reporter: [['list']],
  outputDir: '../../test-results',
  use: {
    baseURL: 'http://localhost:4173',
    // iPhone 16 portrait profile (393x852 @ 3x, mobile touch)
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    browserName: 'chromium',
    channel: 'chromium',
    headless: true,
    launchOptions: {
      args: [
        '--enable-unsafe-webgpu',
        '--use-gl=angle',
        `--use-angle=${angleBackend}`,
        '--enable-unsafe-swiftshader',
        '--enable-features=Vulkan',
        '--use-vulkan=swiftshader',
        '--ignore-gpu-blocklist',
      ],
    },
  },
  webServer: {
    command: 'pnpm preview',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
