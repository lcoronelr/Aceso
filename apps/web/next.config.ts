import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@acceso/ui', '@acceso/types'],
  output: 'standalone',
};

export default nextConfig;
