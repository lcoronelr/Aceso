import { nodeConfig } from '@acceso/eslint-config/node';

export default [
  ...nodeConfig,
  {
    ignores: ['generated/**'],
  },
];
