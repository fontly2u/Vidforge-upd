import React, { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import {
  ensureTrailingSlashPath,
  getSeoForPath,
  normalizePathname,
} from '../data/seo.ts';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

export const GoogleAnalytics: React.FC = () => {
  const location = useLocation();
  const lastTrackedPathRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.gtag !== 'function') {
      return;
    }

    const normalized = normalizePathname(location.pathname);
    const cleanPath = ensureTrailingSlashPath(normalized);

    // Prevent duplicate page_view events across React StrictMode remounts,
    // repeated renders on the same route, or alias redirects.
    if (lastTrackedPathRef.current === cleanPath) {
      return;
    }
    lastTrackedPathRef.current = cleanPath;

    const seoEntry = getSeoForPath(location.pathname);
    // Omit query strings and hashes so search queries (?q=...) or user parameters are never sent.
    const cleanLocation = `${window.location.origin}${cleanPath}`;

    window.gtag('event', 'page_view', {
      page_title: seoEntry.title,
      page_path: cleanPath,
      page_location: cleanLocation,
    });
  }, [location.pathname]);

  return null;
};
