import type { Metadata, Viewport } from 'next';
import { IBM_Plex_Sans, IBM_Plex_Mono } from 'next/font/google';
import { AuthProvider } from '@/lib/auth-context';
import './globals.css';

const plexSans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-plex-sans',
  display: 'swap',
});

const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-plex-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Acceso',
  description:
    'Gestión digital de acceso de visitantes para condominios y comunidades residenciales.',
  manifest: '/manifest.json',
  // iOS Safari ignores manifest.json's icons/display for "Add to Home
  // Screen" — it needs these specifically. See docs/security.md "PWA
  // pilot experience."
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Acceso',
  },
  icons: {
    icon: '/favicon.png',
    apple: '/icons/apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0f172a',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-NI">
      <body
        className={`${plexSans.variable} ${plexMono.variable} min-h-screen bg-slate-50 font-sans text-slate-900 antialiased`}
      >
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
