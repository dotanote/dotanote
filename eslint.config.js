import js from '@eslint/js';
import ts from 'typescript-eslint';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import prettier from 'eslint-config-prettier';

const SOURCE_FILES = ['src/**/*.{ts,tsx}'];
const ELECTRON_FILES = ['electron/**/*.{js,cjs,mjs}'];

function downgradeToWarn(config) {
  if (!config.rules) return config;
  const rules = {};
  for (const [key, value] of Object.entries(config.rules)) {
    rules[key] = value === 'error' || value === 2 ? 'warn' : value;
  }
  return { ...config, rules };
}

function forFiles(config, files) {
  return { ...config, files };
}

export default [
  { ignores: ['dist/', 'node_modules/', 'coverage/', 'spikes/', '*.config.js'] },
  {
    files: SOURCE_FILES,
    languageOptions: { parserOptions: { project: true }, globals: globals.browser },
  },
  {
    files: ELECTRON_FILES,
    languageOptions: { globals: globals.node },
  },
  downgradeToWarn(js.configs.recommended),
  ...ts.configs.recommendedTypeChecked.map((config) =>
    forFiles(downgradeToWarn(config), SOURCE_FILES)
  ),
  forFiles(downgradeToWarn(react.configs.flat.recommended), SOURCE_FILES),
  forFiles(downgradeToWarn(react.configs.flat['jsx-runtime']), SOURCE_FILES),
  forFiles(downgradeToWarn(reactHooks.configs.flat['recommended-latest']), SOURCE_FILES),
  prettier,
  {
    files: SOURCE_FILES,
    rules: {
      'react/react-in-jsx-scope': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^React$' }],
    },
  },
];
