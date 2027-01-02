import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { getDb } from '../lib/firebase.ts';
import { slugify } from './sanitizeHtml.ts';

export type ConversionEventType =
  | 'article_view'
  | 'article_to_tool_click'
  | 'tool_launch_from_article'
  | 'tool_interaction_started'
  | 'tool_interaction_completed';

const ALLOWED_TOOL_IDS = new Set([
  'transcript-generator',
  'thumbnail-downloader',
  'tags-extractor',
  'title-description',
  'transcript-summarizer',
  'none',
]);

function generateEventId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `evt_${Date.now()}_${rand}`;
}

/**
 * Records privacy-respecting, non-PII article-to-tool conversion events.
 * Sends non-identifying slug + toolId + eventType only (never URLs, transcripts, search text, or PII).
 */
export function trackArticleConversionEvent(
  eventType: ConversionEventType,
  rawArticleSlug: string,
  rawToolId = 'none'
): void {
  const articleSlug = slugify(rawArticleSlug);
  const toolId = ALLOWED_TOOL_IDS.has(rawToolId) ? rawToolId : 'none';
  if (!articleSlug) return;

  // 1. Optional GA4 event using existing gtag() instance (no duplicate page_view).
  if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
    window.gtag('event', eventType, {
      article_slug: articleSlug,
      tool_id: toolId,
    });
  }

  // 2. Non-blocking Firestore append for VidForge Tool Conversion Intelligence.
  // Never blocks navigation or breaks public tools if Firestore is offline.
  try {
    void getDb()
      .then((db) =>
        setDoc(doc(db, 'conversionEvents', generateEventId()), {
          articleSlug,
          toolId,
          eventType,
          createdAt: serverTimestamp(),
        })
      )
      .catch(() => {
        // Silently ignore offline/quota telemetry errors so UX is never disrupted
      });
  } catch {
    // Ignore
  }
}

const ATTRIBUTION_KEY = 'vidforge_article_attribution';

export function rememberArticleAttribution(articleSlug: string): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = slugify(articleSlug);
    if (!clean) return;
    window.sessionStorage.setItem(
      ATTRIBUTION_KEY,
      JSON.stringify({ slug: clean, at: Date.now() })
    );
  } catch {
    // Ignore
  }
}

export function consumeArticleAttribution(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(ATTRIBUTION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { slug?: string; at?: number };
    if (!parsed.slug || !parsed.at) return null;
    // Expire attribution after 30 minutes
    if (Date.now() - parsed.at > 30 * 60 * 1000) {
      window.sessionStorage.removeItem(ATTRIBUTION_KEY);
      return null;
    }
    return slugify(parsed.slug);
  } catch {
    return null;
  }
}
