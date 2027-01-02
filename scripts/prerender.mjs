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
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function decodeFirestoreValue(val) {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map(decodeFirestoreValue);
  }
  if ('mapValue' in val) {
    const out = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreDoc(doc) {
  const name = doc.name || '';
  const id = name.split('/').pop() || '';
  const out = { id };
  for (const [k, v] of Object.entries(doc.fields || {})) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

async function fetchPublishedArticlesForPrerender() {
  try {
    let projectId = (process.env.FIREBASE_PROJECT_ID || '').trim();
    let databaseId = (process.env.FIREBASE_DATABASE_ID || '').trim();
    if (!projectId || !databaseId) {
      try {
        const configRaw = await fs.readFile(path.join(ROOT, 'firebase-applet-config.json'), 'utf8');
        const cfg = JSON.parse(configRaw);
        projectId = projectId || cfg.projectId || '';
        databaseId = databaseId || cfg.firestoreDatabaseId || '';
      } catch {
        // Local config file intentionally absent on CI/Netlify when env vars are omitted
      }
    }
    if (!projectId || !databaseId) return [];
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents:runQuery`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'articles' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'published' },
            },
          },
          limit: 200,
        },
      }),
    });
    clearTimeout(timer);
    if (!res.ok) {
      console.warn(`[prerender] Firestore published article query skipped (HTTP ${res.status})`);
      return [];
    }
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    return rows
      .filter((r) => r && r.document)
      .map((r) => decodeFirestoreDoc(r.document))
      .filter((a) => a.slug && a.title && a.status === 'published' && !a.noindex);
  } catch (err) {
    console.warn('[prerender] Published articles fetch skipped (offline or unavailable):', err?.message || err);
    return [];
  }
}

function buildSitemapXml(routes, publishedArticles, siteUrl) {
  const lastmodDefault = new Date().toISOString().slice(0, 10);
  const seen = new Set();
  const entries = [];

  for (const route of routes) {
    const cleanPath = route.path.replace(/\/+$/, '');
    const loc = !cleanPath || cleanPath === '/' ? `${siteUrl}/` : `${siteUrl}${cleanPath}/`;
    if (seen.has(loc)) continue;
    seen.add(loc);
    entries.push(`  <url>\n    <loc>${escapeXml(loc)}</loc>\n    <lastmod>${lastmodDefault}</lastmod>\n  </url>`);
  }

  for (const article of publishedArticles) {
    const loc = `${siteUrl}/blog/${article.slug}/`;
    if (seen.has(loc)) continue;
    seen.add(loc);
    const lm = String(article.updatedAt || article.publishedAt || lastmodDefault).slice(0, 10);
    entries.push(`  <url>\n    <loc>${escapeXml(loc)}</loc>\n    <lastmod>${escapeXml(lm)}</lastmod>\n  </url>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join('\n')}
</urlset>
`;
}

function buildRssFeedXml(publishedArticles, siteUrl) {
  const nowRfc = new Date().toUTCString();
  const items = publishedArticles
    .slice(0, 50)
    .map((a) => {
      const link = `${siteUrl}/blog/${a.slug}/`;
      const pubDate = a.publishedAt ? new Date(a.publishedAt).toUTCString() : nowRfc;
      return `    <item>
      <title>${escapeXml(a.title)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <description>${escapeXml(a.metaDescription || a.excerpt || '')}</description>
      <pubDate>${escapeXml(pubDate)}</pubDate>
    </item>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>VidForge Creator Guides</title>
    <link>${escapeXml(`${siteUrl}/blog/`)}</link>
    <description>Practical YouTube SEO, transcript, thumbnail, and creator workflow guides from VidForge.</description>
    <language>en-us</language>
    <lastBuildDate>${escapeXml(nowRfc)}</lastBuildDate>
    <atom:link href="${escapeXml(`${siteUrl}/feed.xml`)}" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`;
}

function buildRobotsTxt(siteUrl) {
  const lines = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /admin/',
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
    buildArticleJsonLd,
  } = ssrEntry;

  const rawSiteUrl = process.env.VITE_SITE_URL || fileEnv.VITE_SITE_URL || DEFAULT_SITE_URL;
  const siteUrl = normalizeSiteUrl(rawSiteUrl) || DEFAULT_SITE_URL;

  const publishedArticles = await fetchPublishedArticlesForPrerender();
  console.log(`[prerender] Loaded ${publishedArticles.length} published article(s) from Firestore for prerendering.`);

  const routesToPrerender = [...INDEXABLE_ROUTES, SEARCH_SEO, NOT_FOUND_SEO];

  for (const route of routesToPrerender) {
    const blogData = route.path === '/blog' ? { articles: publishedArticles } : null;
    const appHtml = render(route.path, blogData);
    const headTags = renderHeadTags(route, siteUrl);
    const fullHtml = template
      .replace(SEO_MARKER_RE, `<!-- SEO:START -->\n    ${headTags}\n    <!-- SEO:END -->`)
      .replace(ROOT_DIV_MARKER, `<div id="root">${appHtml}</div>`);

    const outPath = outputPathForRoute(route.path);
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, fullHtml, 'utf8');
    console.log(`[prerender] ${route.path} -> ${path.relative(ROOT, outPath)} (${route.robots})`);
  }

  // Prerender each published article + category/author archive
  const categorySlugs = new Set();
  const authorSlugs = new Set();
  for (const article of publishedArticles) {
    const articlePath = `/blog/${article.slug}`;
    const appHtml = render(articlePath, { article, articles: publishedArticles });
    const seoEntry = {
      path: articlePath,
      title: article.seoTitle || `${article.title} | VidForge`,
      description: article.metaDescription || article.excerpt || 'VidForge creator guide.',
      robots: 'index,follow',
      indexable: true,
      ogType: 'article',
      buildJsonLd: (origin) => (buildArticleJsonLd ? buildArticleJsonLd(article, origin) : null),
    };
    const headTags = renderHeadTags(seoEntry, siteUrl);
    const fullHtml = template
      .replace(SEO_MARKER_RE, `<!-- SEO:START -->\n    ${headTags}\n    <!-- SEO:END -->`)
      .replace(ROOT_DIV_MARKER, `<div id="root">${appHtml}</div>`);
    const outPath = outputPathForRoute(articlePath);
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, fullHtml, 'utf8');
    console.log(`[prerender] ${articlePath} -> ${path.relative(ROOT, outPath)} (article)`);

    if (article.categorySlug) categorySlugs.add(article.categorySlug);
    if (article.authorSlug) authorSlugs.add(article.authorSlug);
  }

  for (const catSlug of categorySlugs) {
    const catPath = `/blog/category/${catSlug}`;
    const appHtml = render(catPath, {
      articles: publishedArticles.filter((a) => a.categorySlug === catSlug),
    });
    const headTags = renderHeadTags(
      {
        path: catPath,
        title: `${catSlug.replace(/-/g, ' ')} Guides | VidForge Blog`,
        description: `Browse VidForge creator guides in ${catSlug.replace(/-/g, ' ')}.`,
        robots: 'index,follow',
        indexable: true,
        ogType: 'website',
      },
      siteUrl
    );
    const fullHtml = template
      .replace(SEO_MARKER_RE, `<!-- SEO:START -->\n    ${headTags}\n    <!-- SEO:END -->`)
      .replace(ROOT_DIV_MARKER, `<div id="root">${appHtml}</div>`);
    const outPath = outputPathForRoute(catPath);
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, fullHtml, 'utf8');
  }

  for (const authSlug of authorSlugs) {
    const authPath = `/authors/${authSlug}`;
    const appHtml = render(authPath, {
      articles: publishedArticles.filter((a) => (a.authorSlug || 'vidforge-editorial') === authSlug),
    });
    const headTags = renderHeadTags(
      {
        path: authPath,
        title: `${authSlug.replace(/-/g, ' ')} — Author | VidForge`,
        description: `Articles authored by ${authSlug.replace(/-/g, ' ')} on VidForge.`,
        robots: 'index,follow',
        indexable: true,
        ogType: 'website',
      },
      siteUrl
    );
    const fullHtml = template
      .replace(SEO_MARKER_RE, `<!-- SEO:START -->\n    ${headTags}\n    <!-- SEO:END -->`)
      .replace(ROOT_DIV_MARKER, `<div id="root">${appHtml}</div>`);
    const outPath = outputPathForRoute(authPath);
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, fullHtml, 'utf8');
  }

  await fs.writeFile(
    path.join(DIST_DIR, 'sitemap.xml'),
    buildSitemapXml(INDEXABLE_ROUTES, publishedArticles, siteUrl),
    'utf8'
  );
  await fs.writeFile(
    path.join(DIST_DIR, 'feed.xml'),
    buildRssFeedXml(publishedArticles, siteUrl),
    'utf8'
  );
  await fs.writeFile(path.join(DIST_DIR, 'robots.txt'), buildRobotsTxt(siteUrl), 'utf8');

  console.log(
    `[seo] Generated sitemap.xml (${INDEXABLE_ROUTES.length + publishedArticles.length} URLs), feed.xml (${publishedArticles.length} items), and robots.txt for ${siteUrl}`
  );

  await fs.rm(SSR_DIR, { recursive: true, force: true });
}

run().catch((err) => {
  console.error('[prerender] Failed:', err);
  process.exit(1);
});
