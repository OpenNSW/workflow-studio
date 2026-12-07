import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', '.claude/worktrees']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommendedTypeChecked,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    rules: {
      'arrow-body-style': ['error', 'as-needed'],
    },
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
      parserOptions: {
        project: ['./tsconfig.app.json', './tsconfig.node.json', './tsconfig.test.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ['src/**/*.test.{ts,tsx}', 'src/test/**/*.ts', 'src/server/**/*.ts'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
  {
    // The domain model runs in the browser and stays free of React, Node and the other layers.
    files: ['src/domain/**/*.ts'],
    ignores: ['src/domain/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(?!@/domain/|@/shared/|jsonc-parser$|prettier/(standalone|plugins/(babel|estree))$)',
              message:
                'src/domain imports only @/domain, @/shared, jsonc-parser and prettier/standalone with its babel and estree plugins.',
            },
          ],
        },
      ],
    },
  },
  {
    // change.ts is imported by workspace.ts and editorMeta.ts, so it takes only types from workspace.ts.
    files: ['src/domain/change.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/domain/workspace',
              allowTypeImports: true,
              message: 'change.ts imports only types from @/domain/workspace; a value import makes a cycle.',
            },
          ],
          patterns: [
            {
              regex: '^(?!@/domain/|@/shared/)',
              message: 'src/domain imports only @/domain and @/shared.',
            },
          ],
        },
      ],
    },
  },
  {
    // Domain tests may also read fixtures and run Prettier itself.
    files: ['src/domain/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/client/**', '@/server/**', '@/workspace/**', '@/App'],
              message: 'Domain tests import only the domain and shared layers.',
            },
          ],
        },
      ],
    },
  },
  {
    // Shared code is imported by the domain and the server, so it imports only its own directory.
    files: ['src/shared/**/*.ts'],
    ignores: ['src/shared/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [{ regex: '^(?!\\./[^/]+$)', message: 'src/shared imports only files in src/shared.' }],
        },
      ],
    },
  },
  {
    // The local API runs in Node, loaded by vite.config.ts without the @/ alias, so it imports only Node, Vite's
    // types and its own directory and src/shared.
    files: ['src/server/**/*.ts'],
    ignores: ['src/server/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(?!node:|vite$|\\./[^/]+$|\\.\\./shared/[^/]+$)',
              message: 'src/server imports only node:*, vite, files in src/server and files in src/shared.',
            },
          ],
        },
      ],
    },
  },
  {
    // The graph, layout and selection logic is plain TypeScript, usable without React or the other layers.
    files: ['src/canvas/graph/**/*.ts'],
    ignores: ['src/canvas/graph/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(?!@/domain/|@/shared/|@/canvas/graph/|@/ui/keys$|@dagrejs/dagre$)',
              message:
                'src/canvas/graph imports only @/domain, @/shared, @/canvas/graph, @/ui/keys and @dagrejs/dagre.',
            },
          ],
        },
      ],
    },
  },
  {
    // Shared form controls and key helpers know nothing of workflows, so every editor can use them.
    files: ['src/ui/**/*.{ts,tsx}'],
    ignores: ['src/ui/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/canvas/**', '@/domain/**', '@/workspace/**', '@/app/**', '@/task/**', '@/App'],
              message: 'src/ui imports no canvas, domain, workspace, app or task code.',
            },
          ],
        },
      ],
    },
  },
  {
    // The browser client talks to the server over HTTP only.
    files: ['src/client/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['@/server/**', '**/server/**'], message: 'src/client does not import src/server.' }] },
      ],
    },
  },
])
