import { SerwistProvider } from '@serwist/turbopack/react';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { OpenInBrowserBanner } from '../components/open-in-browser.tsx';
import { getTranslator } from '../i18n/server.ts';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslator();
  return {
    applicationName: t('app.title'),
    title: { default: t('app.title'), template: `%s · ${t('app.title')}` },
    description: t('app.description'),
    appleWebApp: { capable: true, statusBarStyle: 'default', title: t('app.title') },
    formatDetection: { telephone: false },
    icons: { apple: '/icons/apple-touch-icon.png' },
  };
}

export const viewport: Viewport = {
  themeColor: '#ffffff',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { locale, t } = await getTranslator();
  return (
    <html lang={locale}>
      <body>
        <OpenInBrowserBanner t={t} />
        <SerwistProvider swUrl="/serwist/sw.js">{children}</SerwistProvider>
      </body>
    </html>
  );
}
