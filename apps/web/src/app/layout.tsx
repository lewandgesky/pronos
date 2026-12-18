import { SerwistProvider } from '@serwist/turbopack/react';
import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import Script from 'next/script';
import type { ReactNode } from 'react';
import { BackgroundRotator } from '../components/background-rotator.tsx';
import { InstallPrompt } from '../components/install-prompt.tsx';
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
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang={locale}>
      <body>
        {/* Keeps Chrome's early install event until the install sheet hydrates. */}
        <Script src="/pwa-capture.js" strategy="beforeInteractive" nonce={nonce} />
        <BackgroundRotator />
        <OpenInBrowserBanner t={t} />
        <SerwistProvider swUrl="/serwist/sw.js">{children}</SerwistProvider>
        <InstallPrompt
          labels={{
            title: t('install.title'),
            body: t('install.body'),
            install: t('install.cta'),
            later: t('install.later'),
            iosStep1: t('install.ios.step1'),
            iosStep2: t('install.ios.step2'),
            iosStep3: t('install.ios.step3'),
            iosDone: t('install.ios.done'),
          }}
        />
      </body>
    </html>
  );
}
