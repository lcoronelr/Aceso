import type { Metadata, Viewport } from 'next';
import { AuthProvider } from '@/lib/auth-context';
import './globals.css';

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
  themeColor: '#f5f5f7',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-NI">
      <body className="min-h-screen bg-[#f5f5f7] font-sans text-slate-900 antialiased">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
