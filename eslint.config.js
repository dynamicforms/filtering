import velis from 'eslint-config-velis';

export default [
  ...velis,
  {
    rules: {
      'no-redeclare': 'off',
      '@typescript-eslint/no-redeclare': 'error',
      // An underscore prefix marks an intentionally unused parameter, variable or caught error, as in the Python code.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['docs/.vitepress/config.ts'],
    languageOptions: { parserOptions: { project: './docs/.vitepress/tsconfig.json' } },
  },
  {
    files: ['docs/examples/**/*.ts'],
    languageOptions: { parserOptions: { project: './docs/examples/tsconfig.json' } },
    // The examples import the package by name; the paths of their tsconfig resolve it to the sources.
    settings: { 'import-x/resolver': { typescript: { project: './docs/examples/tsconfig.json' } } },
  },
  {
    ignores: [
      '.venv/*',
      'dist/*',
      'coverage/*',
      'packages/*',
      'node_modules/*',
      'vite.config.ts',
      'docs/.vitepress/cache/*',
      'docs/.vitepress/dist/*',
    ],
  },
];
