import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/', 'node_modules/', 'coverage/', '**/.wrangler/'] },
  js.configs.recommended,
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser }
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'prefer-const': 'error',
      'no-var': 'error'
    }
  },
  {
    files: ['server/**', 'scripts/**', 'examples/**/server.js', 'test/**', 'redteam/**', '*.config.js'],
    languageOptions: { globals: { ...globals.node } }
  },
  {
    files: ['cloudflare/**'],
    languageOptions: { globals: { ...globals.serviceworker } }
  }
];
