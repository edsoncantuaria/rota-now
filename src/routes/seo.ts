import { Hono } from 'hono';
import type { AppBindings } from '../env';

/** Public pages listed for search engines. Absolute addresses come from APP_URL, per deployment. */
const PUBLIC_PATHS = ['/', '/app.html', '/entrar.html'];

export const seoRoutes = new Hono<AppBindings>();

seoRoutes.get('/robots.txt', (c) =>
  c.text(`User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${c.env.APP_URL}/sitemap.xml\n`),
);

seoRoutes.get('/sitemap.xml', (c) => {
  const urls = PUBLIC_PATHS.map((path) => `  <url><loc>${c.env.APP_URL}${path}</loc></url>`);
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    '</urlset>',
  ].join('\n');
  return c.body(xml, 200, { 'content-type': 'application/xml; charset=utf-8' });
});
