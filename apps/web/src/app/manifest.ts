import type { MetadataRoute } from 'next';
import { translator } from '../i18n/messages.ts';

/** Web app manifest (§11): standalone display, maskable icons, theme colour. */
export default function manifest(): MetadataRoute.Manifest {
  const t = translator('fr');
  return {
    name: t('app.title'),
    short_name: t('app.title'),
    description: t('app.description'),
    lang: 'fr',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#2b3a2c',
    theme_color: '#ffffff',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      {
        src: '/icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
