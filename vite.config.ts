import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  build: { target: ['es2022', 'safari16', 'chrome107'], assetsInlineLimit: 0, chunkSizeWarningLimit: 1200, outDir: 'release/web' },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30000 },
});
