import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { buildLocalPackageAliases } from './scripts/local-package-aliases.mjs';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const { viteAliases, inlineMatchers } = buildLocalPackageAliases({ celerovaRoot: rootDir });

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}', 'packages/*/tests/**/*.test.{ts,tsx}', 'packages/*/src/**/*.test.{ts,tsx}'],
    server: {
      deps: {
        inline: inlineMatchers,
      },
    },
  },
  resolve: {
    alias: [
      ...viteAliases,
      { find: /^@\//, replacement: `${path.resolve(rootDir, 'src')}/` },
    ],
    dedupe: ['react', 'react-dom'],
  },
});
