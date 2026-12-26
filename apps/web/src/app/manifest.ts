import type { MetadataRoute } from 'next';

/** On the home screen of a phone, OpenCall opens like any other app. An iPhone rings only from there. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'OpenCall',
    short_name: 'OpenCall',
    start_url: '/inbox',
    display: 'standalone',
    background_color: '#fcfdfc',
    theme_color: '#ecefec',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
