import type { NextConfig } from 'next';

// Evaluated when the Next.js server process starts (this is 'standalone'
// output, not a static export), so this reads the real runtime API_URL,
// not a build-time placeholder.
//
// NEXT_PUBLIC_API_URL is deliberately allowed to be an empty string (not
// just unset) — that's the signal apps/web/src/lib/api.ts uses to mean
// "call the API via a same-origin relative path instead of an absolute
// cross-origin URL" (see the `rewrites()` proxy below for why: Safari
// blocks third-party cookies outright regardless of SameSite, so a real
// deployment needs the browser to see the API as the *same* origin as
// the page, not a real cross-origin call at all — see docs/security.md
// "Cookies"). `??` only falls back on null/undefined, so an explicit
// empty string correctly skips the fallback here.
const apiUrlEnv = process.env.NEXT_PUBLIC_API_URL;
const apiOrigin = apiUrlEnv ? new URL(apiUrlEnv).origin : null;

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
 * origin so fetch()/XHR calls to it aren't blocked — omitted entirely
 * when the API is reached via the same-origin proxy below, since 'self'
 * already covers that case and there is no separate origin to name.
 * Permissions-Policy explicitly ALLOWS camera for same-origin (the QR
 * scanner's whole reason for existing) while still denying it to any
 * embedded cross-origin frame.
 */
const isProduction = process.env.NODE_ENV === 'production';
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProduction ? '' : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${apiOrigin ? ` ${apiOrigin}` : ''}`,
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
    return [
      { source: '/:path*', headers: securityHeaders },
      // Both carry a single-use token in the URL: never leak it via Referer.
      ...['/activate', '/reset-password'].map((source) => ({
        source,
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      })),
    ];
  },
  // Same-origin API proxy: when API_INTERNAL_URL is set (a server-only
  // var, never exposed to the browser — Railway's private-network
  // address for the API service, e.g. http://accesoapi.railway.internal:4000),
  // the browser's own fetches never leave apps/web's origin at all
  // (NEXT_PUBLIC_API_URL is set to "" alongside this, so
  // apps/web/src/lib/api.ts calls relative paths like `/api/v1/...`,
  // and this rewrite forwards them server-side). Solves Safari's default
  // third-party-cookie blocking — Safari refuses to store a cookie set by
  // a genuinely different origin than the page regardless of SameSite,
  // which broke real login persistence the moment web and API landed on
  // different Railway-assigned subdomains (see docs/security.md
  // "Cookies"). A no-op when unset (local dev, where the browser talks
  // directly cross-port to the API instead — same-site there already).
  async rewrites() {
    const internalApiUrl = process.env.API_INTERNAL_URL;
    if (!internalApiUrl) return [];
    return [{ source: '/api/v1/:path*', destination: `${internalApiUrl}/api/v1/:path*` }];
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
