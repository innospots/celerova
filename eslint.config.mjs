import js from '@eslint/js'
import importX from 'eslint-plugin-import-x'
import tseslint from 'typescript-eslint'

const nodeGlobals = {
  Buffer: 'readonly',
  URL: 'readonly',
  URLSearchParams: 'readonly',
  AbortController: 'readonly',
  Response: 'readonly',
  Request: 'readonly',
  Headers: 'readonly',
  console: 'readonly',
  fetch: 'readonly',
  process: 'readonly',
  setTimeout: 'readonly',
  clearTimeout: 'readonly',
}

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/dist-module/**',
      '**/coverage/**',
      '**/playwright-report/**',
      '**/test-results/**',
      'apps/portal/config/**',
      '.data/**',
      'extensions/**',
      '.tmp/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: [
      'scripts/**/*.{js,mjs,ts}',
      '*.{js,mjs,ts}',
      'apps/portal/src/server/**/*.ts',
      'tests/fixtures/*/scripts/**/*.{js,mjs,ts}',
    ],
    languageOptions: { globals: nodeGlobals },
  },
  {
    plugins: { 'import-x': importX },
    rules: {
      'import-x/no-cycle': ['error', { maxDepth: 6 }],
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      'no-console': 'off',
    },
  },
  {
    files: ['packages/contracts/src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            'react',
            'react-dom',
            '@pactor-app/*',
            '@comlino/*',
            'cordis',
            'node:*',
            'fs',
            'path',
          ],
        },
      ],
    },
  },
  {
    files: ['packages/console/src/clients/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            '@celerova/prototype-api',
            '**/fixture*',
            'node:*',
            'cordis',
            '**/server/**',
          ],
        },
      ],
    },
  },
  {
    files: ['apps/portal/src/web/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: ['@celerova/prototype-api', 'node:*'],
        },
      ],
    },
  },
)
