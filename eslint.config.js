import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const STORE_IDS = ['zepto', 'blinkit', 'instamart', 'bigbasket', 'amazon', 'flipkart'];

const siblingAdapterRules = STORE_IDS.map((storeId) => {
  const otherStores = STORE_IDS.filter((other) => other !== storeId);
  return {
    files: [`src/adapters/${storeId}/**/*.ts`],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...otherStores.map((other) => ({
              group: [
                `../${other}`,
                `../${other}/*`,
                `@/adapters/${other}`,
                `@/adapters/${other}/*`,
              ],
              message: `Store adapter "${storeId}" must not import sibling adapter "${other}" (SRS §4.4).`,
            })),
            {
              group: ['@/ui/*', '@/background/*', '@/platform/*'],
              message: 'Store adapters may only depend on core and shared adapter utilities.',
            },
          ],
        },
      ],
    },
  };
});

export default tseslint.config(
  {
    ignores: [
      '.output/**',
      '.wxt/**',
      'dist/**',
      'extension/**',
      'downloads/**',
      'node_modules/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
    },
  },
  // SRS §4.4: core imports NOTHING from other app folders or browser/UI libraries.
  {
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '../adapters*',
                '../background*',
                '../content*',
                '../ui*',
                '../platform*',
                '@/adapters*',
                '@/background*',
                '@/content*',
                '@/ui*',
                '@/platform*',
                'react',
                'react-dom*',
                'leaflet*',
                'wxt*',
              ],
              message:
                'src/core must remain pure TypeScript and import nothing outside src/core (SRS §4.4).',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'chrome', message: 'src/core must not access browser extension APIs.' },
        { name: 'window', message: 'src/core must not access window.' },
        { name: 'document', message: 'src/core must not access document.' },
      ],
    },
  },
  // SRS §4.4: adapters must never import each other.
  ...siblingAdapterRules,
  // NFR-13: DOM selectors live ONLY in each store adapter's selectors.ts file.
  {
    files: STORE_IDS.map((id) => `src/adapters/${id}/!(selectors).ts`),
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'CallExpression[callee.property.name=/^(querySelector|querySelectorAll|getElementById|getElementsByClassName|getElementsByTagName)$/]',
          message: 'Keep all DOM selectors inside selectors.ts (NFR-13).',
        },
      ],
    },
  },
);
