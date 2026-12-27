import { defineConfig, type Plugin } from 'vite';
import hosting from './vercel.json' with { type: 'json' };

/** Link previews need full addresses. Vercel provides the domain; set SITE_URL for any other host. */
function siteUrl(): Plugin {
  const domain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const site = (process.env.SITE_URL ?? (domain ? `https://${domain}` : '')).replace(/\/$/, '');
  return {
    name: 'site-url',
    transformIndexHtml: (html) => html.replaceAll('__SITE_URL__', site),
  };
}

export default defineConfig({
  plugins: [siteUrl()],
  server: { port: 5173 },
  // Preview with the same security headers as the live site, so problems show up here first
  preview: {
    headers: Object.fromEntries(
      hosting.headers.find((h) => h.source === '/(.*)')!.headers.map((h) => [h.key, h.value]),
    ),
  },
  // Three.js is most of the bundle and is needed at once, so splitting it gains nothing
  build: { chunkSizeWarningLimit: 900 },
});
