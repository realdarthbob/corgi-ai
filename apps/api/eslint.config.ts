import base from '@corgi-ai/config/eslint';
import { defineConfig } from 'eslint/config';
import globals from 'globals';

const fastifyOnly = [
  { group: ['fastify', '@fastify/*'], message: 'Services and DAOs must not know about HTTP.' }
];

export default defineConfig(
  base,
  {
    languageOptions: {
      globals: globals.node,
      parserOptions: { tsconfigRootDir: import.meta.dirname }
    }
  },
  {
    files: ['src/routes/**/*.ts'],
    ignores: ['src/routes/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['@/dao/*', '**/dao/*'], message: 'Routes call services, not DAOs.' },
            { group: ['@/db/*', '**/db/*'], message: 'Routes must not touch the database layer.' },
            {
              group: ['@/storage/*', '**/storage/*'],
              message: 'Routes must not touch the filesystem layer.'
            }
          ]
        }
      ]
    }
  },
  {
    files: ['src/services/**/*.ts', 'src/dao/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: fastifyOnly }] }
  },
  {
    files: ['src/utils/**/*.ts'],
    ignores: ['src/utils/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@/routes/*',
                '@/services/*',
                '@/dao/*',
                '@/db/*',
                '@/storage/*',
                '**/routes/*',
                '**/services/*',
                '**/dao/*',
                '**/db/*',
                '**/storage/*'
              ],
              message: 'Utils import no other layer.'
            }
          ]
        }
      ]
    }
  }
);
