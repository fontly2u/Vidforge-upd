import React, { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import {
  SITE_NAME,
  getConfiguredSiteUrl,
  getSeoForPath,
  normalizePathname,
} from '../data/seo.ts';

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  let tag = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attr, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

function removeMeta(attr: 'name' | 'property', key: string): void {
  const tag = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (tag) tag.remove();
}

function upsertCanonical(href?: string): void {
  const existing = document.head.querySelector('link[rel="canonical"]');
  if (!href) {
    if (existing) existing.remove();
    return;
  }
  if (existing) {
    existing.setAttribute('href', href);
  } else {
    const link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    link.setAttribute('href', href);
    document.head.appendChild(link);
  }
}

function upsertJsonLd(data: Record<string, unknown> | null): void {
  const existing = document.head.querySelector('script[type="application/ld+json"][data-vidforge-seo="true"]');
  if (!data) {
    if (existing) existing.remove();
    return;
  }
  const serialized = JSON.stringify(data);
  if (existing) {
    existing.textContent = serialized;
  } else {
    const script = document.createElement('script');
    script.type = 'application/ld+json';
    script.setAttribute('data-vidforge-seo', 'true');
    script.textContent = serialized;
    document.head.appendChild(script);
  }
}

export const SeoHead: React.FC = () => {
  const location = useLocation();

  useEffect(() => {
    const entry = getSeoForPath(location.pathname);
    const siteUrl = getConfiguredSiteUrl();
    const canonicalPath = normalizePathname(location.pathname);
    const canonicalUrl =
      entry.indexable && siteUrl
        ? canonicalPath === '/'
          ? `${siteUrl}/`
          : `${siteUrl}${entry.path}`
        : undefined;

    document.title = entry.title;
    upsertMeta('name', 'description', entry.description);
    upsertMeta('name', 'robots', entry.robots);

    upsertCanonical(canonicalUrl);

    const ogImageUrl = `${siteUrl}/pwa-512x512.png`;

    upsertMeta('property', 'og:type', entry.ogType);
    upsertMeta('property', 'og:locale', 'en_US');
    upsertMeta('property', 'og:site_name', SITE_NAME);
    upsertMeta('property', 'og:title', entry.title);
    upsertMeta('property', 'og:description', entry.description);
    upsertMeta('property', 'og:image', ogImageUrl);
    upsertMeta('property', 'og:image:width', '512');
    upsertMeta('property', 'og:image:height', '512');
    upsertMeta('property', 'og:image:alt', entry.title);
    if (canonicalUrl) {
      upsertMeta('property', 'og:url', canonicalUrl);
    } else {
      removeMeta('property', 'og:url');
    }

    upsertMeta('name', 'twitter:card', 'summary');
    upsertMeta('name', 'twitter:title', entry.title);
    upsertMeta('name', 'twitter:description', entry.description);
    upsertMeta('name', 'twitter:image', ogImageUrl);

    const jsonLd = entry.buildJsonLd ? entry.buildJsonLd(siteUrl) : null;
    upsertJsonLd(jsonLd);
  }, [location.pathname]);

  return null;
};
