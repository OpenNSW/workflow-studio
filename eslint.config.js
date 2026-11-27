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
    files: ['src/**/*.test.{ts,tsx}', 'src/test/**/*.ts'],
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
])
