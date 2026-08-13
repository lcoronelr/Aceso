import nextConfig from 'eslint-config-next';
import prettier from 'eslint-config-prettier';

/** @type {import('eslint').Linter.Config[]} */
const config = [
  ...nextConfig,
  prettier,
  {
    ignores: ['.next/**', 'out/**', 'next-env.d.ts'],
  },
];

export default config;
