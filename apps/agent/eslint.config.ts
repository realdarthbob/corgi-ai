import base from '@corgi-ai/config/eslint';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';

export default defineConfig(base, globalIgnores(['.langgraph_api']), {
  languageOptions: {
    globals: globals.node,
    parserOptions: { tsconfigRootDir: import.meta.dirname }
  },
  rules: {
    '@typescript-eslint/no-extraneous-class': ['error', { allowStaticOnly: true }]
  }
});
