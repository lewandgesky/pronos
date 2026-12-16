// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/.next-verify/**',
      '**/.next-demo/**',
      '**/.lighthouseci/**',
      '**/test-results/**',
      '**/next-env.d.ts',
      '**/lighthouserc.cjs',
      // Plain browser script served as is (PWA install capture, 5 lines, reviewed by hand).
      'apps/web/public/pwa-capture.js',
      // k6 scripts run in k6's own JavaScript runtime, not Node.
      'load/**',
      'scripts/**',
      '**/scripts/**',
      'supabase/migrations/**',
      'supabase/tests/**',
      'supabase/functions/*/index.ts',
      'docs/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ['eslint.config.js'],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // ADR-01: no `any`, ever.
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      // INV-10: money is integer XAF. Float parsing is banned; use Number.parseInt + xaf().
      'no-restricted-globals': [
        'error',
        {
          name: 'parseFloat',
          message: 'INV-10: money is integer XAF. Use xaf() from @pronostics/shared.',
        },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Number', property: 'parseFloat', message: 'INV-10: money is integer XAF.' },
        {
          property: 'toFixed',
          message: 'INV-10: money is integer XAF; format with Intl at display time.',
        },
      ],
      // INV-03 / INV-09: never log raw values from the console; use the structured logger.
      'no-console': 'error',
    },
  },
  {
    files: ['eslint.config.js'],
    ...tseslint.configs.disableTypeChecked,
  },
);
