import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

/** Lets a phone add the panel to its home screen as an app (opens without the browser bars). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'SAB KUCH pharmacy panel',
    short_name: 'SK Partner',
    start_url: './',
    scope: './',
    display: 'standalone',
    background_color: '#f7f5fa',
    theme_color: '#241a3a',
    icons: [{ src: 'icon.png', sizes: '512x512', type: 'image/png', purpose: 'any' }],
  };
}
