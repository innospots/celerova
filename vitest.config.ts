import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}', 'packages/*/tests/**/*.test.{ts,tsx}', 'packages/*/src/**/*.test.{ts,tsx}'],
    server: {
      deps: {
        inline: true,
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(rootDir, 'src'),
      'lucide-react': path.resolve(rootDir, 'packages/task-app/node_modules/lucide-react'),
    },
    dedupe: ['react', 'react-dom'],
  },
});
