import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const rootDir = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  root: rootDir,
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup-dom.ts'],
    include: [
      'tests/architecture/**/*.test.{ts,tsx}',
      'tests/contracts/**/*.test.{ts,tsx}',
      'tests/extensions/**/*.test.{ts,tsx}',
      'tests/fixtures/**/*.test.{ts,tsx}',
      'tests/unit/**/*.test.{ts,tsx}',
      'packages/*/test/**/*.test.{ts,tsx}',
      'apps/*/test/**/*.test.{ts,tsx}',
    ],
    testTimeout: 30_000,
    restoreMocks: true,
    server: {
      deps: {
        inline: [/@pactor-app\//, /@pactor-pro\//],
      },
    },
  },
  resolve: {
    alias: {
      '@celerova/contracts': fileURLToPath(
        new URL('./packages/contracts/src/index.ts', import.meta.url),
      ),
    },
    dedupe: ['react', 'react-dom'],
  },
})
