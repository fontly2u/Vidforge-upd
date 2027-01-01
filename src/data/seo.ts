import { TOOLS_REGISTRY } from './tools.ts';
import {
  FaqItem,
  TAGS_EXTRACTOR_FAQS,
  THUMBNAIL_DOWNLOADER_FAQS,
  TITLE_DESCRIPTION_FAQS,
  TRANSCRIPT_GENERATOR_FAQS,
  TRANSCRIPT_SUMMARIZER_FAQS,
  VIDFORGE_FAQS,
} from './faqs.ts';

export const SITE_NAME = 'VidForge';
export const DEFAULT_SITE_URL = 'https://vidforgehq.netlify.app';
export const SITE_DEFAULT_DESCRIPTION =
  'Free YouTube creator toolkit for word-for-word transcripts, verified 1280×720 thumbnails, SEO tags, 10 title angles, and summaries. No account required.';

export interface RouteSeoEntry {
  path: string;
  title: string;
  description: string;
  robots: 'index,follow' | 'noindex,follow' | 'noindex,nofollow';
  indexable: boolean;
  ogType: 'website' | 'article';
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

function buildFaqSchemaNode(faqs: FaqItem[], pageUrl?: string): Record<string, unknown> {
  return {
    '@type': 'FAQPage',
    ...(pageUrl ? { url: pageUrl } : {}),
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.a,
      },
    })),
  };
}

function buildToolAppSchema(
  siteUrl: string,
  path: string,
  name: string,
  description: string,
  faqs?: FaqItem[]
): Record<string, unknown> {
  const url = buildAbsoluteUrl(siteUrl, path);
  const webAppNode: Record<string, unknown> = {
    '@type': 'WebApplication',
    name,
    description,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Any',
    browserRequirements: 'Requires JavaScript',
    isAccessibleForFree: true,
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
    },
    ...(url ? { url } : {}),
    isPartOf: {
      '@type': 'WebSite',
      name: SITE_NAME,
      ...(siteUrl ? { url: `${siteUrl}/` } : {}),
    },
  };

  if (faqs && faqs.length > 0) {
    return {
      '@context': 'https://schema.org',
      '@graph': [webAppNode, buildFaqSchemaNode(faqs, url)],
    };
  }

  return {
    '@context': 'https://schema.org',
    ...webAppNode,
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
            offers: {
              '@type': 'Offer',
              price: '0',
              priceCurrency: 'USD',
            },
            ...(homeUrl ? { url: homeUrl } : {}),
          },
        ],
      };
    },
  },
  {
    path: '/tools',
    title: 'All YouTube Creator Tools — Extract & Optimize | VidForge',
    description:
      'Compare and launch VidForge’s 5 free YouTube utilities across Extractors, Optimization, and Generation: transcripts, thumbnails, tags, titles, and summaries.',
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
          'Compare and launch VidForge’s 5 free YouTube utilities across Extractors, Optimization, and Generation.',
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
    title: 'YouTube Transcript Generator (TXT, SRT, VTT) | VidForge',
    description:
      'Transcribe spoken words from public YouTube videos and Shorts with [mm:ss] timestamps. Search spoken phrases, copy text, or export TXT, SRT, and VTT files free.',
    robots: 'index,follow',
    indexable: true,
    ogType: 'website',
    buildJsonLd: (siteUrl) =>
      buildToolAppSchema(
        siteUrl,
        '/tools/transcript-generator',
        'VidForge YouTube Transcript Generator',
        'Transcribe spoken words from public YouTube videos and Shorts with [mm:ss] timestamps, search spoken phrases, and export clean TXT, SRT, or VTT files.',
        TRANSCRIPT_GENERATOR_FAQS
      ),
  },
  {
    path: '/tools/thumbnail-downloader',
    title: 'YouTube Thumbnail Downloader (Verified 1280×720) | VidForge',
    description:
      'Preview and download real YouTube thumbnails in MaxRes (1280×720), SD, HQ, and MQ. Verifies actual JPEG dimensions and filters 120×90 placeholders.',
    robots: 'index,follow',
    indexable: true,
    ogType: 'website',
    buildJsonLd: (siteUrl) =>
      buildToolAppSchema(
        siteUrl,
        '/tools/thumbnail-downloader',
        'VidForge YouTube Thumbnail Downloader',
        'Preview and download public YouTube video thumbnails across MaxRes (1280×720), SD, HQ, and MQ after verifying real dimensions and filtering 120×90 placeholders.',
        THUMBNAIL_DOWNLOADER_FAQS
      ),
  },
  {
    path: '/tools/tags-extractor',
    title: 'YouTube Tags Extractor & 500-Char Generator | VidForge',
    description:
      'Extract public tags and video metadata from YouTube URLs or generate Primary, Supporting, and Long-tail SEO tags inside YouTube Studio’s 500-character budget.',
    robots: 'index,follow',
    indexable: true,
    ogType: 'website',
    buildJsonLd: (siteUrl) =>
      buildToolAppSchema(
        siteUrl,
        '/tools/tags-extractor',
        'VidForge Tags Extractor & Generator',
        'Extract real public tags from YouTube video URLs or generate categorized SEO tag suggestions within YouTube Studio’s 500-character limit.',
        TAGS_EXTRACTOR_FAQS
      ),
  },
  {
    path: '/tools/title-description-generator',
    title: 'YouTube Title & Description Generator (10 Angles) | VidForge',
    description:
      'Generate 10 strategy-backed YouTube title options with character counts, grounded descriptions, and hashtags tailored to your topic, summary, and audience.',
    robots: 'index,follow',
    indexable: true,
    ogType: 'website',
    buildJsonLd: (siteUrl) =>
      buildToolAppSchema(
        siteUrl,
        '/tools/title-description-generator',
        'VidForge Title & Description Generator',
        'Generate 10 strategy-backed YouTube video titles with character counts, grounded descriptions, and hashtags tailored to your topic, target audience, and tone.',
        TITLE_DESCRIPTION_FAQS
      ),
  },
  {
    path: '/tools/transcript-summarizer',
    title: 'YouTube Transcript Summarizer — 5 Modes | VidForge',
    description:
      'Turn transcripts up to 48,000 characters into Key Points, Short TL;DR, Detailed sections, Takeaways, and Chapters in one pass with TXT export.',
    robots: 'index,follow',
    indexable: true,
    ogType: 'website',
    buildJsonLd: (siteUrl) =>
      buildToolAppSchema(
        siteUrl,
        '/tools/transcript-summarizer',
        'VidForge Transcript Summarizer',
        'Summarize transcripts up to 48,000 characters into Key Points, Short summaries, Detailed sections, Takeaways, and Chapters in one pass.',
        TRANSCRIPT_SUMMARIZER_FAQS
      ),
  },
  {
    path: '/about',
    title: 'About VidForge — Account-Free YouTube Creator Tools',
    description:
      'Learn how VidForge delivers 5 fast, account-free YouTube creator utilities with local browser shortcuts and stateless server-side processing.',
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
          'Learn how VidForge delivers 5 fast, account-free YouTube creator utilities with local browser shortcuts and stateless server-side processing.',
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
    title: 'Help & FAQ — Transcripts, Thumbnails & Tags | VidForge',
    description:
      'Get clear answers on YouTube transcript exports (TXT, SRT, VTT), 1280×720 thumbnail checks, 500-char tags, 48,000-char summaries, and privacy.',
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
      'Read how VidForge handles browser localStorage, stateless API processing, zero user accounts, YouTube trademarks, and responsible usage.',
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
          'Read how VidForge handles browser localStorage, stateless API processing, zero user accounts, YouTube trademarks, and responsible usage.',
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
    path: '/blog',
    title: 'Creator Guides & YouTube SEO Blog | VidForge',
    description:
      'Practical guides on YouTube transcripts, thumbnails, titles, tags, summaries, and sustainable creator workflows from the VidForge editorial team.',
    robots: 'index,follow',
    indexable: true,
    ogType: 'website',
    buildJsonLd: (siteUrl) => {
      const pageUrl = buildAbsoluteUrl(siteUrl, '/blog');
      return {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: 'VidForge Creator Guides',
        description:
          'Practical guides on YouTube transcripts, thumbnails, titles, tags, summaries, and sustainable creator workflows.',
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

export const ADMIN_SEO: RouteSeoEntry = {
  path: '/admin',
  title: 'VidForge Growth Admin',
  description: 'Internal VidForge content and organic growth administration dashboard.',
  robots: 'noindex,nofollow',
  indexable: false,
  ogType: 'website',
};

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
  if (normalized === '/admin' || normalized.startsWith('/admin/')) {
    return ADMIN_SEO;
  }
  if (normalized === '/search') {
    return SEARCH_SEO;
  }
  if (normalized === '/blog') {
    return ROUTE_SEO.find((r) => r.path === '/blog') || NOT_FOUND_SEO;
  }
  if (normalized.startsWith('/blog/category/')) {
    const slug = normalized.replace('/blog/category/', '').replace(/\/.*$/, '');
    const label = slug.replace(/-/g, ' ');
    return {
      path: normalized,
      title: `${label} Guides | VidForge Blog`,
      description: `Browse VidForge creator guides covering ${label}.`,
      robots: 'index,follow',
      indexable: true,
      ogType: 'website',
    };
  }
  if (normalized.startsWith('/blog/tag/')) {
    const slug = normalized.replace('/blog/tag/', '').replace(/\/.*$/, '');
    return {
      path: normalized,
      title: `#${slug} | VidForge Blog`,
      description: `VidForge creator guides tagged with ${slug}.`,
      robots: 'noindex,follow',
      indexable: false,
      ogType: 'website',
    };
  }
  if (normalized.startsWith('/authors/')) {
    const slug = normalized.replace('/authors/', '').replace(/\/.*$/, '');
    const label = slug.replace(/-/g, ' ');
    return {
      path: normalized,
      title: `${label} — Author | VidForge`,
      description: `Articles authored by ${label} on VidForge.`,
      robots: 'index,follow',
      indexable: true,
      ogType: 'website',
    };
  }
  if (normalized.startsWith('/blog/')) {
    const slug = normalized.replace('/blog/', '').replace(/\/.*$/, '');
    const label = slug.replace(/-/g, ' ');
    return {
      path: normalized,
      title: `${label} | VidForge`,
      description: 'Practical YouTube creator guide from VidForge.',
      robots: 'index,follow',
      indexable: true,
      ogType: 'article',
    };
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
