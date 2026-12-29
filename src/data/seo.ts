import { TOOLS_REGISTRY } from './tools.ts';
import { VIDFORGE_FAQS } from './faqs.ts';

export const SITE_NAME = 'VidForge';
export const DEFAULT_SITE_URL = 'https://vidforgehq.netlify.app';
export const SITE_DEFAULT_DESCRIPTION =
  'Free browser-based YouTube creator toolkit for transcripts, HD thumbnails, tags, titles, descriptions, and summaries. No account required.';

export interface RouteSeoEntry {
  path: string;
  title: string;
  description: string;
  robots: 'index,follow' | 'noindex,follow';
  indexable: boolean;
  ogType: 'website';
  buildJsonLd?: (siteUrl: string) => Record<string, unknown> | null;
}

/**
 * Normalizes a configured production site origin (e.g. from VITE_SITE_URL).
 * Returns an empty string when invalid.
 */
export function normalizeSiteUrl(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function getConfiguredSiteUrl(): string {
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_SITE_URL as string | undefined)
      : undefined;
  return normalizeSiteUrl(envUrl) || DEFAULT_SITE_URL;
}

export function ensureTrailingSlashPath(path: string): string {
  const clean = path.trim().replace(/\/+$/, '');
  if (!clean || clean === '/') return '/';
  const withLeading = clean.startsWith('/') ? clean : `/${clean}`;
  return `${withLeading}/`;
}

export function buildAbsoluteUrl(siteUrl: string, path: string): string | undefined {
  if (!siteUrl) return undefined;
  return `${siteUrl}${ensureTrailingSlashPath(path)}`;
}

function buildToolAppSchema(
  siteUrl: string,
  path: string,
  name: string,
  description: string
): Record<string, unknown> {
  const url = buildAbsoluteUrl(siteUrl, path);
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name,
    description,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Any',
    browserRequirements: 'Requires JavaScript',
    isAccessibleForFree: true,
    ...(url ? { url } : {}),
    isPartOf: {
      '@type': 'WebSite',
      name: SITE_NAME,
      ...(siteUrl ? { url: `${siteUrl}/` } : {}),
    },
  };
}

export const ROUTE_SEO: RouteSeoEntry[] = [
  {
    path: '/',
    title: 'VidForge — Free YouTube Creator Tools Suite',
    description: SITE_DEFAULT_DESCRIPTION,
    robots: 'index,follow',
    indexable: true,
    ogType: 'website',
    buildJsonLd: (siteUrl) => {
      const homeUrl = buildAbsoluteUrl(siteUrl, '/');
      return {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebSite',
            name: SITE_NAME,
            description: SITE_DEFAULT_DESCRIPTION,
            ...(homeUrl ? { url: homeUrl } : {}),
          },
          {
            '@type': 'WebApplication',
            name: SITE_NAME,
            description: SITE_DEFAULT_DESCRIPTION,
            applicationCategory: 'UtilitiesApplication',
            operatingSystem: 'Any',
            browserRequirements: 'Requires JavaScript',
            isAccessibleForFree: true,
            ...(homeUrl ? { url: homeUrl } : {}),
          },
        ],
      };
    },
  },
  {
    path: '/tools',
    title: 'All YouTube Creator Tools | VidForge',
    description:
      "Browse VidForge's browser-based YouTube utilities for transcripts, thumbnails, tags, title drafting, and transcript summaries—free with no sign-up.",
    robots: 'index,follow',
    indexable: true,
    ogType: 'website',
    buildJsonLd: (siteUrl) => {
      const pageUrl = buildAbsoluteUrl(siteUrl, '/tools');
      return {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: 'All YouTube Creator Tools',
        description:
          "Browse VidForge's browser-based YouTube utilities for transcripts, thumbnails, tags, title drafting, and transcript summaries.",
        ...(pageUrl ? { url: pageUrl } : {}),
        isPartOf: {
          '@type': 'WebSite',
          name: SITE_NAME,
          ...(siteUrl ? { url: `${siteUrl}/` } : {}),
        },
        mainEntity: {
          '@type': 'ItemList',
          itemListElement: TOOLS_REGISTRY.map((tool, index) => {
            const toolUrl = buildAbsoluteUrl(siteUrl, tool.path);
            return {
              '@type': 'ListItem',
              position: index + 1,
              name: tool.name,
              ...(toolUrl ? { url: toolUrl } : {}),
            };
          }),
        },
      };
    },
  },
  {
    path: '/tools/transcript-generator',
    title: 'YouTube Transcript Generator | VidForge',
    description:
      'Generate word-for-word timestamped transcripts from public YouTube videos, search spoken phrases, and export clean TXT, SRT, or VTT files.',
    robots: 'index,follow',
    indexable: true,
    ogType: 'website',
    buildJsonLd: (siteUrl) =>
      buildToolAppSchema(
        siteUrl,
        '/tools/transcript-generator',
        'VidForge YouTube Transcript Generator',
        'Generate word-for-word timestamped transcripts from public YouTube videos, search spoken phrases, and export clean TXT, SRT, or VTT files.'
      ),
  },
  {
    path: '/tools/thumbnail-downloader',
    title: 'YouTube Thumbnail Downloader (HD MaxRes) | VidForge',
    description:
      'Preview and download public YouTube video thumbnails across MaxRes HD, SD, HQ, and MQ resolutions directly from any video URL or ID.',
    robots: 'index,follow',
    indexable: true,
    ogType: 'website',
    buildJsonLd: (siteUrl) =>
      buildToolAppSchema(
        siteUrl,
        '/tools/thumbnail-downloader',
        'VidForge YouTube Thumbnail Downloader',
        'Preview and download public YouTube video thumbnails across MaxRes HD, SD, HQ, and MQ resolutions directly from any video URL or ID.'
      ),
  },
  {
    path: '/tools/tags-extractor',
    title: 'YouTube Tags Extractor & Generator | VidForge',
    description:
      'Extract real public tags from YouTube video URLs or generate AI-powered SEO tag suggestions from your video topic with one-click copy.',
    robots: 'index,follow',
    indexable: true,
    ogType: 'website',
    buildJsonLd: (siteUrl) =>
      buildToolAppSchema(
        siteUrl,
        '/tools/tags-extractor',
        'VidForge Tags Extractor & Generator',
        'Extract real public tags from YouTube video URLs or generate AI-powered SEO tag suggestions from your video topic with one-click copy.'
      ),
  },
  {
    path: '/tools/title-description-generator',
    title: 'YouTube Title & Description Generator | VidForge',
    description:
      'Generate strategy-backed YouTube video titles, structured descriptions, and hashtags tailored to your topic, target audience, and tone.',
    robots: 'index,follow',
    indexable: true,
    ogType: 'website',
    buildJsonLd: (siteUrl) =>
      buildToolAppSchema(
        siteUrl,
        '/tools/title-description-generator',
        'VidForge Title & Description Generator',
        'Generate strategy-backed YouTube video titles, structured descriptions, and hashtags tailored to your topic, target audience, and tone.'
      ),
  },
  {
    path: '/tools/transcript-summarizer',
    title: 'YouTube Transcript Summarizer | VidForge',
    description:
      'Summarize video transcripts into structured key points, short summaries, detailed sections, takeaways, and chapter outlines.',
    robots: 'index,follow',
    indexable: true,
    ogType: 'website',
    buildJsonLd: (siteUrl) =>
      buildToolAppSchema(
        siteUrl,
        '/tools/transcript-summarizer',
        'VidForge Transcript Summarizer',
        'Summarize video transcripts into structured key points, short summaries, detailed sections, takeaways, and chapter outlines.'
      ),
  },
  {
    path: '/about',
    title: 'About VidForge — Independent Creator Tools',
    description:
      'Learn why VidForge is built as a fast, dark-mode-first browser suite for YouTube creators with local storage privacy and no account walls.',
    robots: 'index,follow',
    indexable: true,
    ogType: 'website',
    buildJsonLd: (siteUrl) => {
      const pageUrl = buildAbsoluteUrl(siteUrl, '/about');
      return {
        '@context': 'https://schema.org',
        '@type': 'AboutPage',
        name: 'About VidForge',
        description:
          'Learn why VidForge is built as a fast, dark-mode-first browser suite for YouTube creators with local storage privacy and no account walls.',
        ...(pageUrl ? { url: pageUrl } : {}),
        isPartOf: {
          '@type': 'WebSite',
          name: SITE_NAME,
          ...(siteUrl ? { url: `${siteUrl}/` } : {}),
        },
      };
    },
  },
  {
    path: '/help',
    title: 'Help & FAQ — VidForge Creator Tools',
    description:
      'Find clear answers about transcript subtitle exports, YouTube thumbnail resolutions, local browser storage, and using VidForge tools.',
    robots: 'index,follow',
    indexable: true,
    ogType: 'website',
    buildJsonLd: (siteUrl) => {
      const pageUrl = buildAbsoluteUrl(siteUrl, '/help');
      return {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        name: 'VidForge Help & Frequently Asked Questions',
        ...(pageUrl ? { url: pageUrl } : {}),
        mainEntity: VIDFORGE_FAQS.map((faq) => ({
          '@type': 'Question',
          name: faq.q,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faq.a,
          },
        })),
      };
    },
  },
  {
    path: '/privacy',
    title: 'Privacy Policy & Legal Notices | VidForge',
    description:
      'Read how VidForge handles browser local storage, personal data, YouTube trademarks, and responsible usage across all creator tools.',
    robots: 'index,follow',
    indexable: true,
    ogType: 'website',
    buildJsonLd: (siteUrl) => {
      const pageUrl = buildAbsoluteUrl(siteUrl, '/privacy');
      return {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: 'Privacy Policy & Legal Notices',
        description:
          'Read how VidForge handles browser local storage, personal data, YouTube trademarks, and responsible usage across all creator tools.',
        ...(pageUrl ? { url: pageUrl } : {}),
        isPartOf: {
          '@type': 'WebSite',
          name: SITE_NAME,
          ...(siteUrl ? { url: `${siteUrl}/` } : {}),
        },
      };
    },
  },
];

export const SEARCH_SEO: RouteSeoEntry = {
  path: '/search',
  title: 'Search Creator Tools | VidForge',
  description:
    "Search VidForge's browser-based YouTube creator utilities by tool name, category, or workflow task.",
  robots: 'noindex,follow',
  indexable: false,
  ogType: 'website',
};

export const NOT_FOUND_SEO: RouteSeoEntry = {
  path: '/404',
  title: 'Page Not Found | VidForge',
  description:
    'The requested page could not be found on VidForge. Return to the homepage or browse all available YouTube creator tools.',
  robots: 'noindex,follow',
  indexable: false,
  ogType: 'website',
};

export const INDEXABLE_ROUTES = ROUTE_SEO.filter((r) => r.indexable);

export function normalizePathname(pathname: string): string {
  const clean = pathname.split('?')[0].split('#')[0];
  if (!clean || clean === '/') return '/';
  const normalized = clean.replace(/\/+$/, '');
  if (normalized === '/tools/title-description') {
    return '/tools/title-description-generator';
  }
  return normalized || '/';
}

export function getSeoForPath(pathname: string): RouteSeoEntry {
  const normalized = normalizePathname(pathname);
  if (normalized === '/search') {
    return SEARCH_SEO;
  }
  const matched = ROUTE_SEO.find((r) => r.path === normalized);
  return matched || NOT_FOUND_SEO;
}

export function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function renderHeadTags(entry: RouteSeoEntry, siteUrl: string): string {
  const safeSiteUrl = normalizeSiteUrl(siteUrl) || DEFAULT_SITE_URL;
  const canonicalUrl =
    entry.indexable ? buildAbsoluteUrl(safeSiteUrl, entry.path) : undefined;
  const ogImageUrl = `${safeSiteUrl}/pwa-512x512.png`;
  const jsonLd = entry.buildJsonLd ? entry.buildJsonLd(safeSiteUrl) : null;

  const lines: string[] = [
    `<title>${escapeHtmlAttr(entry.title)}</title>`,
    `<meta name="description" content="${escapeHtmlAttr(entry.description)}" />`,
    `<meta name="robots" content="${entry.robots}" />`,
  ];

  if (canonicalUrl) {
    lines.push(`<link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`);
  }

  lines.push(
    `<meta property="og:type" content="${entry.ogType}" />`,
    `<meta property="og:locale" content="en_US" />`,
    `<meta property="og:site_name" content="${escapeHtmlAttr(SITE_NAME)}" />`,
    `<meta property="og:title" content="${escapeHtmlAttr(entry.title)}" />`,
    `<meta property="og:description" content="${escapeHtmlAttr(entry.description)}" />`,
    `<meta property="og:image" content="${escapeHtmlAttr(ogImageUrl)}" />`,
    `<meta property="og:image:width" content="512" />`,
    `<meta property="og:image:height" content="512" />`,
    `<meta property="og:image:alt" content="${escapeHtmlAttr(entry.title)}" />`
  );

  if (canonicalUrl) {
    lines.push(`<meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`);
  }

  lines.push(
    `<meta name="twitter:card" content="summary" />`,
    `<meta name="twitter:title" content="${escapeHtmlAttr(entry.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtmlAttr(entry.description)}" />`,
    `<meta name="twitter:image" content="${escapeHtmlAttr(ogImageUrl)}" />`
  );

  if (jsonLd) {
    const safeJson = JSON.stringify(jsonLd).replace(/</g, '\\u003c');
    lines.push(
      `<script type="application/ld+json" data-vidforge-seo="true">${safeJson}</script>`
    );
  }

  return lines.join('\n    ');
}
