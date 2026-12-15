import tseslint from 'typescript-eslint';

export default tseslint.config(
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
  {
    ignores: [
      'dist/',
      '.expo/',
      'node_modules/',
      'babel.config.cjs',
      'metro.config.cjs',
      'vitest.config.ts',
      'eslint.config.mjs',
      '**/__tests__/',
      'src/test-utils/',
    ],
  },
);
