import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { buildLocalPackageAliases } from './scripts/local-package-aliases.mjs';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const { viteAliases, inlineMatchers } = buildLocalPackageAliases({ celerovaRoot: rootDir });

function localPnpmPackageDir(pnpmPrefix: string, packageName: string): string {
  const pnpmDir = path.join(rootDir, 'node_modules/.pnpm');
  const entry = fs.readdirSync(pnpmDir).find((name) => name.startsWith(pnpmPrefix));
  if (!entry) throw new Error(`Package ${pnpmPrefix} not found in ${pnpmDir}`);
  return path.join(pnpmDir, entry, 'node_modules', packageName);
}

const baseUiReactDir = localPnpmPackageDir('@base-ui+react@', '@base-ui/react');
const baseUiUtilsDir = localPnpmPackageDir('@base-ui+utils@', '@base-ui/utils');
const useSyncStoreDir = localPnpmPackageDir('use-sync-external-store@', 'use-sync-external-store');

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}', 'packages/*/tests/**/*.test.{ts,tsx}', 'packages/*/src/**/*.test.{ts,tsx}'],
    server: {
      deps: {
        inline: [...inlineMatchers, /@base-ui/, /use-sync-external-store/],
      },
    },
  },
  resolve: {
    alias: [
      { find: /^@base-ui\/react(\/.*)?$/, replacement: `${baseUiReactDir}$1` },
      { find: /^@base-ui\/utils(\/.*)?$/, replacement: `${baseUiUtilsDir}$1` },
      { find: /^use-sync-external-store(\/.*)?$/, replacement: `${useSyncStoreDir}$1` },
      { find: /^react\/jsx-runtime$/, replacement: path.resolve(rootDir, 'node_modules/react/jsx-runtime.js') },
      { find: /^react\/jsx-dev-runtime$/, replacement: path.resolve(rootDir, 'node_modules/react/jsx-dev-runtime.js') },
      { find: /^react$/, replacement: path.resolve(rootDir, 'node_modules/react/index.js') },
      { find: /^react-dom\/client$/, replacement: path.resolve(rootDir, 'node_modules/react-dom/client.js') },
      { find: /^react-dom$/, replacement: path.resolve(rootDir, 'node_modules/react-dom/index.js') },
      ...viteAliases,
      { find: /^@\//, replacement: `${path.resolve(rootDir, 'src')}/` },
    ],
    dedupe: ['react', 'react-dom'],
  },
});
