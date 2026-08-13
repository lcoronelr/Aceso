import { nodeConfig } from '@acceso/eslint-config/node';

export default [
  ...nodeConfig,
  {
    rules: {
      // Nest relies on decorators + parameter properties, which read as
      // "empty" constructors to this rule.
      '@typescript-eslint/no-useless-constructor': 'off',
    },
  },
];
