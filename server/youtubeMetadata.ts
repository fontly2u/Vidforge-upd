import { BASE_API_SECURITY_HEADERS } from './httpHeaders.ts';

export interface YouTubeVideoThumbnails {
  default?: string;
  medium?: string;
  high?: string;
  standard?: string;
  maxres?: string;
}

export interface YouTubeVideoMetadata {
  videoId: string;
  title: string;
  channelTitle: string;
  description: string;
  publishedAt: string | null;
  thumbnails: YouTubeVideoThumbnails;
  tags: string[];
  tagsAvailable: boolean;
}

export type YouTubeApiErrorCode =
  | 'METHOD_NOT_ALLOWED'
  | 'MISSING_INPUT'
  | 'INVALID_URL'
  | 'INVALID_VIDEO_ID'
  | 'VIDEO_NOT_FOUND'
  | 'QUOTA_EXCEEDED'
  | 'MISSING_CONFIG'
  | 'INVALID_API_KEY'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'UPSTREAM_ERROR';

export interface YouTubeApiErrorBody {
  error: {
    code: YouTubeApiErrorCode;
    message: string;
  };
}

const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
]);

const JSON_HEADERS_BASE = {
  ...BASE_API_SECURITY_HEADERS,
  'Content-Type': 'application/json; charset=utf-8',
};

function jsonResponse(
  body: YouTubeVideoMetadata | YouTubeApiErrorBody,
  status: number,
  cacheControl = 'no-store'
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...JSON_HEADERS_BASE,
      'Cache-Control': cacheControl,
    },
  });
}

function errorResponse(
  code: YouTubeApiErrorCode,
  message: string,
  status: number
): Response {
  return jsonResponse({ error: { code, message } }, status, 'no-store');
}

function safeHttpsUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Strictly validates a user-supplied YouTube URL or 11-character video ID.
 * Never fetches the user-supplied URL itself; only extracts a validated ID
 * to pass to the official YouTube Data API v3 endpoint.
 */
export function parseYouTubeVideoInput(
  rawUrl?: string | null,
  rawId?: string | null
): { ok: true; videoId: string } | { ok: false; code: 'MISSING_INPUT' | 'INVALID_URL' | 'INVALID_VIDEO_ID'; message: string } {
  const idParam = (rawId ?? '').trim();
  const urlParam = (rawUrl ?? '').trim();

  if (!idParam && !urlParam) {
    return {
      ok: false,
      code: 'MISSING_INPUT',
      message: 'Please provide a YouTube video URL or 11-character video ID.',
    };
  }

  if (idParam) {
    if (idParam.length > 32 || !YOUTUBE_VIDEO_ID_RE.test(idParam)) {
      return {
        ok: false,
        code: 'INVALID_VIDEO_ID',
        message: 'Invalid YouTube video ID. Video IDs must be exactly 11 characters.',
      };
    }
    return { ok: true, videoId: idParam };
  }

  if (urlParam.length > 500) {
    return {
      ok: false,
      code: 'INVALID_URL',
      message: 'The submitted URL is too long to be a valid YouTube link.',
    };
  }

  // Allow direct 11-character video ID pasted into the URL field
  if (YOUTUBE_VIDEO_ID_RE.test(urlParam)) {
    return { ok: true, videoId: urlParam };
  }

  // Add https:// only when a hostname like youtube.com/... or youtu.be/... is pasted without a scheme
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(urlParam)
    ? urlParam
    : `https://${urlParam}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      ok: false,
      code: 'INVALID_URL',
      message: 'Please enter a valid YouTube URL (e.g., https://www.youtube.com/watch?v=...).',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      code: 'INVALID_URL',
      message: 'Only http:// and https:// YouTube URLs are supported.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return {
      ok: false,
      code: 'INVALID_URL',
      message: 'Only youtube.com and youtu.be video links are supported.',
    };
  }

  let extractedId: string | null = null;
  const segments = parsed.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be') {
    extractedId = segments[0] ?? null;
  } else if (parsed.pathname === '/watch') {
    extractedId = parsed.searchParams.get('v');
  } else if (
    segments.length >= 2 &&
    ['shorts', 'embed', 'v', 'live'].includes(segments[0].toLowerCase())
  ) {
    extractedId = segments[1];
  } else if (parsed.searchParams.has('v')) {
    extractedId = parsed.searchParams.get('v');
  }

  if (!extractedId || !YOUTUBE_VIDEO_ID_RE.test(extractedId)) {
    return {
      ok: false,
      code: 'INVALID_VIDEO_ID',
      message: 'Could not find a valid 11-character YouTube video ID in that URL.',
    };
  }

  return { ok: true, videoId: extractedId };
}

interface GoogleApiErrorPayload {
  error?: {
    code?: number;
    message?: string;
    errors?: Array<{ reason?: string }>;
    details?: Array<{ reason?: string }>;
  };
}

interface YouTubeVideosListPayload {
  items?: Array<{
    id?: string;
    snippet?: {
      title?: string;
      channelTitle?: string;
      description?: string;
      publishedAt?: string;
      tags?: unknown;
      thumbnails?: {
        default?: { url?: string };
        medium?: { url?: string };
        high?: { url?: string };
        standard?: { url?: string };
        maxres?: { url?: string };
      };
    };
  }>;
}

function classifyGoogleApiError(status: number, payload: GoogleApiErrorPayload | null): Response {
  const reasons = new Set<string>();
  for (const entry of payload?.error?.errors ?? []) {
    if (entry?.reason) reasons.add(entry.reason);
  }
  for (const entry of payload?.error?.details ?? []) {
    if (entry?.reason) reasons.add(entry.reason);
  }

  if (
    status === 429 ||
    reasons.has('quotaExceeded') ||
    reasons.has('dailyLimitExceeded') ||
    reasons.has('rateLimitExceeded') ||
    reasons.has('userRateLimitExceeded')
  ) {
    return errorResponse(
      'QUOTA_EXCEEDED',
      'The YouTube Data API quota has been temporarily exhausted. Please try again later.',
      429
    );
  }

  if (
    reasons.has('keyInvalid') ||
    reasons.has('API_KEY_INVALID') ||
    reasons.has('accessNotConfigured') ||
    reasons.has('API_KEY_SERVICE_BLOCKED') ||
    reasons.has('ipRefererBlocked')
  ) {
    return errorResponse(
      'INVALID_API_KEY',
      'Video metadata lookup is temporarily unavailable on the server. Please try again later.',
      503
    );
  }

  if (status === 400 || status === 404) {
    return errorResponse(
      'VIDEO_NOT_FOUND',
      'The requested YouTube video could not be found or is unavailable.',
      404
    );
  }

  return errorResponse(
    'UPSTREAM_ERROR',
    'Unable to retrieve video metadata from YouTube right now. Please try again shortly.',
    502
  );
}

/**
 * Shared Web Standard Request -> Response handler used by both
 * Netlify Functions (production) and the local Vite dev middleware.
 */
export async function handleYouTubeMetadataRequest(
  request: Request,
  apiKey: string | undefined
): Promise<Response> {
  if (request.method !== 'GET') {
    return errorResponse('METHOD_NOT_ALLOWED', 'Only GET requests are allowed.', 405);
  }

  if (!apiKey || !apiKey.trim()) {
    return errorResponse(
      'MISSING_CONFIG',
      'Video metadata lookup is temporarily unavailable on the server.',
      503
    );
  }

  let reqUrl: URL;
  try {
    reqUrl = new URL(request.url);
  } catch {
    return errorResponse('INVALID_URL', 'Malformed request URL.', 400);
  }

  const parsedInput = parseYouTubeVideoInput(
    reqUrl.searchParams.get('url'),
    reqUrl.searchParams.get('id')
  );

  if (!parsedInput.ok) {
    return errorResponse(parsedInput.code, parsedInput.message, 400);
  }

  const apiUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
  apiUrl.searchParams.set('part', 'snippet');
  apiUrl.searchParams.set('id', parsedInput.videoId);
  apiUrl.searchParams.set('key', apiKey.trim());

  let upstream: Response;
  try {
    upstream = await fetch(apiUrl.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
  } catch (err) {
    const isTimeout =
      err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    if (isTimeout) {
      return errorResponse(
        'TIMEOUT',
        'Timed out while contacting the YouTube Data API. Please try again.',
        504
      );
    }
    return errorResponse(
      'NETWORK_ERROR',
      'Network failure while contacting the YouTube Data API. Please try again.',
      502
    );
  }

  if (!upstream.ok) {
    let errorPayload: GoogleApiErrorPayload | null = null;
    try {
      errorPayload = (await upstream.json()) as GoogleApiErrorPayload;
    } catch {
      errorPayload = null;
    }
    return classifyGoogleApiError(upstream.status, errorPayload);
  }

  let payload: YouTubeVideosListPayload;
  try {
    payload = (await upstream.json()) as YouTubeVideosListPayload;
  } catch {
    return errorResponse(
      'UPSTREAM_ERROR',
      'Received an invalid response from the YouTube Data API.',
      502
    );
  }

  const item = payload.items?.[0];
  const snippet = item?.snippet;

  if (!item || !snippet) {
    return errorResponse(
      'VIDEO_NOT_FOUND',
      'Video not found. It may be private, deleted, or the ID may not exist.',
      404
    );
  }

  const rawTags = Array.isArray(snippet.tags)
    ? snippet.tags.filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0)
    : [];

  const thumbnails: YouTubeVideoThumbnails = {
    default: safeHttpsUrl(snippet.thumbnails?.default?.url),
    medium: safeHttpsUrl(snippet.thumbnails?.medium?.url),
    high: safeHttpsUrl(snippet.thumbnails?.high?.url),
    standard: safeHttpsUrl(snippet.thumbnails?.standard?.url),
    maxres: safeHttpsUrl(snippet.thumbnails?.maxres?.url),
  };

  const result: YouTubeVideoMetadata = {
    videoId: item.id || parsedInput.videoId,
    title: typeof snippet.title === 'string' ? snippet.title : '',
    channelTitle: typeof snippet.channelTitle === 'string' ? snippet.channelTitle : '',
    description: typeof snippet.description === 'string' ? snippet.description : '',
    publishedAt: typeof snippet.publishedAt === 'string' ? snippet.publishedAt : null,
    thumbnails,
    tags: rawTags,
    tagsAvailable: rawTags.length > 0,
  };

  return jsonResponse(result, 200, 'public, max-age=3600, s-maxage=3600');
}

export type YouTubeDurationCheckResult =
  | { ok: true; durationSeconds: number }
  | {
      ok: false;
      status: number;
      code: 'DURATION_UNAVAILABLE' | 'VIDEO_NOT_FOUND' | 'QUOTA_EXCEEDED' | 'TIMEOUT';
      message: string;
    };

const DURATION_CACHE_TTL_MS = 10 * 60 * 1000;
const DURATION_CACHE_MAX_ENTRIES = 500;
const durationCache = new Map<string, { durationSeconds: number; expiresAt: number }>();

export function clearYouTubeDurationCacheForTests(): void {
  durationCache.clear();
}

/**
 * Parses an ISO-8601 YouTube duration string (e.g. "PT15M33S", "PT1H2M5S", "P1DT2H")
 * into total integer seconds. Returns null if malformed or absent.
 */
export function parseIso8601DurationSeconds(raw: unknown): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const match = trimmed.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (!match) return null;
  if (!match[1] && !match[2] && !match[3] && !match[4]) return null;

  const days = match[1] ? Number(match[1]) : 0;
  const hours = match[2] ? Number(match[2]) : 0;
  const mins = match[3] ? Number(match[3]) : 0;
  const secs = match[4] ? Number(match[4]) : 0;

  if (![days, hours, mins, secs].every((n) => Number.isFinite(n) && n >= 0)) {
    return null;
  }

  return days * 86_400 + hours * 3_600 + mins * 60 + secs;
}

/**
 * Fetches verified video duration from YouTube Data API v3 (`contentDetails,snippet`)
 * with short-TTL per-video caching to avoid duplicate upstream API calls.
 * Never guesses or permits unknown/live durations.
 */
export async function fetchYouTubeVideoDuration(
  videoId: string,
  apiKey: string | undefined,
  options: {
    fetchImpl?: typeof fetch;
    signal?: AbortSignal;
    timeoutMs?: number;
    nowMs?: () => number;
  } = {}
): Promise<YouTubeDurationCheckResult> {
  const now = (options.nowMs ?? Date.now)();
  const cached = durationCache.get(videoId);
  if (cached && now < cached.expiresAt) {
    return { ok: true, durationSeconds: cached.durationSeconds };
  }

  const cleanKey = apiKey?.trim() || '';
  if (!cleanKey) {
    return {
      ok: false,
      status: 503,
      code: 'DURATION_UNAVAILABLE',
      message: 'Unable to verify video duration right now. Please try again later.',
    };
  }

  const apiUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
  apiUrl.searchParams.set('part', 'contentDetails,snippet');
  apiUrl.searchParams.set('fields', 'items(id,contentDetails/duration,snippet/liveBroadcastContent)');
  apiUrl.searchParams.set('id', videoId);
  apiUrl.searchParams.set('key', cleanKey);

  const timeoutMs = options.timeoutMs ?? 8_000;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const combinedSignal = options.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;

  const doFetch = options.fetchImpl ?? fetch;
  let upstream: Response;
  try {
    upstream = await doFetch(apiUrl.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: combinedSignal,
    });
  } catch (err) {
    if (options.signal?.aborted) {
      return {
        ok: false,
        status: 499,
        code: 'TIMEOUT',
        message: 'The request was cancelled before verification completed.',
      };
    }
    const isTimeout =
      err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    if (isTimeout) {
      return {
        ok: false,
        status: 504,
        code: 'TIMEOUT',
        message: 'Timed out while verifying video length. Please try again.',
      };
    }
    return {
      ok: false,
      status: 503,
      code: 'DURATION_UNAVAILABLE',
      message: 'Unable to verify video duration right now. Please try again shortly.',
    };
  }

  if (!upstream.ok) {
    let errPayload: GoogleApiErrorPayload | null = null;
    try {
      errPayload = (await upstream.json()) as GoogleApiErrorPayload;
    } catch {
      errPayload = null;
    }
    const reasons = new Set<string>();
    for (const entry of errPayload?.error?.errors ?? []) {
      if (entry?.reason) reasons.add(entry.reason);
    }
    if (
      upstream.status === 429 ||
      reasons.has('quotaExceeded') ||
      reasons.has('dailyLimitExceeded') ||
      reasons.has('rateLimitExceeded')
    ) {
      return {
        ok: false,
        status: 429,
        code: 'QUOTA_EXCEEDED',
        message: 'Video verification service is temporarily busy. Please wait and try again shortly.',
      };
    }
    if (upstream.status === 400 || upstream.status === 404) {
      return {
        ok: false,
        status: 404,
        code: 'VIDEO_NOT_FOUND',
        message: 'The requested YouTube video could not be found or is unavailable.',
      };
    }
    return {
      ok: false,
      status: 503,
      code: 'DURATION_UNAVAILABLE',
      message: 'Unable to verify video duration right now. Please try again shortly.',
    };
  }

  let payload: {
    items?: Array<{
      id?: string;
      contentDetails?: { duration?: string };
      snippet?: { liveBroadcastContent?: string };
    }>;
  };
  try {
    payload = (await upstream.json()) as typeof payload;
  } catch {
    return {
      ok: false,
      status: 503,
      code: 'DURATION_UNAVAILABLE',
      message: 'Unable to verify video duration right now. Please try again shortly.',
    };
  }

  const item = payload.items?.[0];
  if (!item) {
    return {
      ok: false,
      status: 404,
      code: 'VIDEO_NOT_FOUND',
      message: 'Video not found. It may be private, deleted, or unavailable.',
    };
  }

  const liveState = item.snippet?.liveBroadcastContent;
  if (liveState === 'live' || liveState === 'upcoming') {
    return {
      ok: false,
      status: 422,
      code: 'DURATION_UNAVAILABLE',
      message: 'Live streams and upcoming premieres cannot be transcribed right now.',
    };
  }

  const durationSeconds = parseIso8601DurationSeconds(item.contentDetails?.duration);
  if (durationSeconds === null || durationSeconds <= 0) {
    return {
      ok: false,
      status: 422,
      code: 'DURATION_UNAVAILABLE',
      message: 'Video duration metadata is unavailable, so this video cannot be verified for transcription.',
    };
  }

  if (durationCache.size >= DURATION_CACHE_MAX_ENTRIES) {
    const oldestKey = durationCache.keys().next().value;
    if (oldestKey) durationCache.delete(oldestKey);
  }
  durationCache.set(videoId, {
    durationSeconds,
    expiresAt: now + DURATION_CACHE_TTL_MS,
  });

  return { ok: true, durationSeconds };
}
