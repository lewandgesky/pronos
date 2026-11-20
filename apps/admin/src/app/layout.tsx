import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { getTranslator } from '../i18n/server.ts';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslator();
  return { title: t('admin.title'), robots: { index: false, follow: false } };
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { locale } = await getTranslator();
  return (
    <html lang={locale}>
      <body>{children}</body>
    </html>
  );
}
