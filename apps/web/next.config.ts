import type { NextConfig } from 'next';

// Evaluated when the Next.js server process starts (this is 'standalone'
// output, not a static export), so this reads the real runtime API_URL,
// not a build-time placeholder.
const apiOrigin = new URL(process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').origin;

/**
 * Deliberately permits 'unsafe-inline' for script-src/style-src: Next.js
 * App Router injects inline hydration data and Tailwind's runtime style
 * tags without a nonce wired through middleware. A nonce-based CSP would
 * be strictly tighter but requires request-level middleware this app
 * doesn't have yet — documented as a Phase 8+ hardening candidate in
 * docs/security.md "Security headers," not silently accepted.
 *
 * 'unsafe-eval' is added to script-src ONLY outside production: Next.js
 * dev mode uses eval() for React Fast Refresh and reconstructing
 * component stacks in the dev overlay — blocking it doesn't break the
 * app, but throws a console error on every page in `pnpm dev`. React
 * itself never calls eval() in a production build, so the compiled
 * output this header actually protects never needs it.
 *
 * worker-src 'self' is required for the qr-scanner Web Worker
 * (/qr-scanner-worker.min.js, same-origin static asset — see
 * scripts/copy-qr-scanner-worker.mjs); connect-src includes the API
 * origin so fetch()/XHR calls to it aren't blocked. Permissions-Policy
 * explicitly ALLOWS camera for same-origin (the QR scanner's whole
 * reason for existing) while still denying it to any embedded
 * cross-origin frame.
 */
const isProduction = process.env.NODE_ENV === 'production';
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProduction ? '' : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' ${apiOrigin}`,
  "worker-src 'self' blob:",
  "media-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: CSP },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@acceso/ui', '@acceso/types'],
  output: 'standalone',
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  // `next dev`'s bundler refuses cross-origin requests for its own internal
  // assets (DNS-rebinding protection) unless the requesting host is
  // allowlisted here. Only relevant in dev - APP_URL is the Mac's LAN IP
  // when testing from a phone on the same Wi-Fi (see
  // docs/local-phone-testing.md); harmless/no-op in production, which
  // doesn't run this bundler at all.
  ...(isProduction
    ? {}
    : { allowedDevOrigins: [new URL(process.env.APP_URL ?? 'http://localhost:3000').hostname] }),
};

export default nextConfig;
