import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadEnv } from 'vite';

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'dist');
const SSR_DIR = path.join(ROOT, 'dist-ssr');
const TEMPLATE_PATH = path.join(DIST_DIR, 'index.html');
const SEO_MARKER_RE = /<!-- SEO:START -->[\s\S]*?<!-- SEO:END -->/;
const ROOT_DIV_MARKER = '<div id="root"></div>';

function escapeXml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildSitemapXml(routes, siteUrl) {
  const lastmod = new Date().toISOString().slice(0, 10);
  const urls = routes
    .map((route) => {
      const cleanPath = route.path.replace(/\/+$/, '');
      const loc = !cleanPath || cleanPath === '/' ? `${siteUrl}/` : `${siteUrl}${cleanPath}/`;
      return `  <url>\n    <loc>${escapeXml(loc)}</loc>\n    <lastmod>${lastmod}</lastmod>\n  </url>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}

function buildRobotsTxt(siteUrl) {
  const lines = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    '',
    `Sitemap: ${siteUrl}/sitemap.xml`,
  ];
  return `${lines.join('\n')}\n`;
}

function outputPathForRoute(routePath) {
  if (routePath === '/') {
    return path.join(DIST_DIR, 'index.html');
  }
  if (routePath === '/404') {
    return path.join(DIST_DIR, '404.html');
  }
  const clean = routePath.replace(/^\/+|\/+$/g, '');
  return path.join(DIST_DIR, clean, 'index.html');
}

async function run() {
  const fileEnv = loadEnv('production', ROOT, 'VITE_');

  const template = await fs.readFile(TEMPLATE_PATH, 'utf8');
  if (!SEO_MARKER_RE.test(template)) {
    throw new Error('Missing <!-- SEO:START --> ... <!-- SEO:END --> marker block in dist/index.html');
  }
  if (!template.includes(ROOT_DIV_MARKER)) {
    throw new Error('Missing <div id="root"></div> mount point in dist/index.html');
  }

  const ssrEntry = await import(pathToFileURL(path.join(SSR_DIR, 'entry-server.js')).href);
  const {
    DEFAULT_SITE_URL,
    render,
    INDEXABLE_ROUTES,
    SEARCH_SEO,
    NOT_FOUND_SEO,
    normalizeSiteUrl,
    renderHeadTags,
  } = ssrEntry;

  const rawSiteUrl = process.env.VITE_SITE_URL || fileEnv.VITE_SITE_URL || DEFAULT_SITE_URL;
  const siteUrl = normalizeSiteUrl(rawSiteUrl) || DEFAULT_SITE_URL;
  const routesToPrerender = [...INDEXABLE_ROUTES, SEARCH_SEO, NOT_FOUND_SEO];

  for (const route of routesToPrerender) {
    const appHtml = render(route.path);
    const headTags = renderHeadTags(route, siteUrl);
    const fullHtml = template
      .replace(SEO_MARKER_RE, `<!-- SEO:START -->\n    ${headTags}\n    <!-- SEO:END -->`)
      .replace(ROOT_DIV_MARKER, `<div id="root">${appHtml}</div>`);

    const outPath = outputPathForRoute(route.path);
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, fullHtml, 'utf8');
    console.log(`[prerender] ${route.path} -> ${path.relative(ROOT, outPath)} (${route.robots})`);
  }

  await fs.writeFile(
    path.join(DIST_DIR, 'sitemap.xml'),
    buildSitemapXml(INDEXABLE_ROUTES, siteUrl),
    'utf8'
  );
  await fs.writeFile(path.join(DIST_DIR, 'robots.txt'), buildRobotsTxt(siteUrl), 'utf8');

  console.log(`[seo] Generated canonical URLs, sitemap.xml (${INDEXABLE_ROUTES.length} URLs), and robots.txt for ${siteUrl}`);

  await fs.rm(SSR_DIR, { recursive: true, force: true });
}

run().catch((err) => {
  console.error('[prerender] Failed:', err);
  process.exit(1);
});
