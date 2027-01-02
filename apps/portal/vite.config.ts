import react from '@vitejs/plugin-react'
import { comlinoModules } from '@comlino/ui-modules/vite'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const appRoot = fileURLToPath(new URL('.', import.meta.url))
const workspaceRoot = fileURLToPath(new URL('../..', import.meta.url))

export default defineConfig({
  root: appRoot,
  plugins: [
    react(),
    comlinoModules({
      root: appRoot,
      workspaceRoot,
      extensionsFile: fileURLToPath(new URL('../../config/extensions.portal.yaml', import.meta.url)),
      storeRoot: fileURLToPath(new URL('../../extensions', import.meta.url)),
      target: 'portal',
    }),
  ],
  build: {
    outDir: 'dist/web',
    emptyOutDir: true,
    sourcemap: true,
  },
  resolve: {
    dedupe: [
      'react',
      'react-dom',
      'pactor-app',
      '@pactor-app/app',
      '@pactor-app/blocks',
      '@pactor-app/chat',
      '@pactor-app/core',
      '@pactor-app/runtime',
      '@pactor-app/ui',
    ],
  },
  server: {
    port: 3000,
    strictPort: true,
  },
})
