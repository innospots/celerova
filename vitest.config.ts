import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const lucideDir = path.dirname(require.resolve('lucide-react/package.json'));

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}', 'packages/*/tests/**/*.test.{ts,tsx}', 'packages/*/src/**/*.test.{ts,tsx}'],
    server: {
      deps: {
        inline: ['@pactor-app', '@pactor-pro', 'react-syntax-highlighter', /\/pactor\/packages\//],
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(rootDir, 'src'),
      'lucide-react': lucideDir,
    },
    dedupe: ['react', 'react-dom'],
  },
});
