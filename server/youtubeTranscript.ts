import { parseYouTubeVideoInput } from './youtubeMetadata.ts';

export const MAX_TRANSCRIPT_REQUEST_BYTES = 4_096;
export const MAX_PROVIDER_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB
const SUPADATA_TIMEOUT_MS = 15_000;
const SUPADATA_TRANSCRIPT_ENDPOINT = 'https://api.supadata.ai/v1/transcript';

export interface TranscriptSegment {
  text: string;
  /** Start offset in milliseconds from provider, or null if absent. */
  offsetMs: number | null;
  /** Duration in milliseconds from provider, or null if absent. */
  durationMs: number | null;
  /** Formatted display timecode (e.g. "00:14" or "01:02:15"), or null when timestamps are absent. */
  timecode: string | null;
  /** Start time in seconds, or null when absent. */
  startSeconds: number | null;
  /** End time in seconds when start and duration are both provided, otherwise null. */
  endSeconds: number | null;
}

export interface YouTubeTranscriptResponse {
  videoId: string;
  videoUrl: string;
  canonicalUrl: string;
  provider: 'supadata';
  mode: 'native';
  language: string | null;
  availableLanguages: string[];
  hasTimestamps: boolean;
  segments: TranscriptSegment[];
  fullText: string;
  wordCount: number;
  charCount: number;
}

export type YouTubeTranscriptErrorCode =
  | 'METHOD_NOT_ALLOWED'
  | 'INVALID_CONTENT_TYPE'
  | 'PAYLOAD_TOO_LARGE'
  | 'INVALID_INPUT'
  | 'MISSING_INPUT'
  | 'INVALID_URL'
  | 'INVALID_VIDEO_ID'
  | 'MISSING_CONFIG'
  | 'PROVIDER_AUTH_ERROR'
  | 'PROVIDER_QUOTA_ERROR'
  | 'TRANSCRIPT_FORBIDDEN'
  | 'TRANSCRIPT_UNAVAILABLE'
  | 'EMPTY_TRANSCRIPT'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'RESPONSE_TOO_LARGE'
  | 'MALFORMED_RESPONSE'
  | 'PROVIDER_ERROR';

export interface YouTubeTranscriptErrorBody {
  error: {
    code: YouTubeTranscriptErrorCode;
    message: string;
  };
}

export interface TranscriptHandlerOptions {
  supadataApiKey?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function jsonResponse(
  body: YouTubeTranscriptResponse | YouTubeTranscriptErrorBody,
  status: number
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: JSON_HEADERS,
  });
}

function errorResponse(
  code: YouTubeTranscriptErrorCode,
  message: string,
  status: number
): Response {
  return jsonResponse({ error: { code, message } }, status);
}

function formatDisplayTimecode(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function sanitizeSegmentText(raw: string): string {
  return decodeHtmlEntities(raw)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function sanitizeLanguageCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length > 32) return null;
  if (!/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(cleaned)) return null;
  return cleaned;
}

function sanitizeOptionalNumber(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
    return null;
  }
  return raw;
}

interface RawSupadataError {
  error?: unknown;
  code?: unknown;
  message?: unknown;
}

function extractSupadataErrorCode(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const obj = payload as RawSupadataError;
  if (typeof obj.error === 'string') return obj.error.toLowerCase();
  if (typeof obj.code === 'string') return obj.code.toLowerCase();
  return '';
}

async function readResponseTextWithLimit(
  response: Response,
  maxBytes: number
): Promise<{ ok: true; text: string } | { ok: false; tooLarge: true }> {
  const declaredLength = response.headers.get('content-length');
  if (declaredLength) {
    const parsedLen = Number(declaredLength);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      return { ok: false, tooLarge: true };
    }
  }

  if (!response.body) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      return { ok: false, tooLarge: true };
    }
    return { ok: true, text };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, tooLarge: true };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const part of chunks) {
    merged.set(part, offset);
    offset += part.byteLength;
  }
  return { ok: true, text: new TextDecoder('utf-8', { fatal: false }).decode(merged) };
}

function classifyProviderFailure(status: number, payload: unknown): Response {
  const providerCode = extractSupadataErrorCode(payload);

  if (status === 206 || providerCode.includes('transcript-unavailable')) {
    return errorResponse(
      'TRANSCRIPT_UNAVAILABLE',
      'No native captions or retrievable transcript were found for this YouTube video. VidForge does not automatically run paid AI transcription.',
      404
    );
  }

  if (status === 401 || providerCode === 'unauthorized') {
    return errorResponse(
      'PROVIDER_AUTH_ERROR',
      'Transcript service authentication failed on the server. Verify SUPADATA_API_KEY configuration.',
      503
    );
  }

  if (status === 402 || providerCode.includes('upgrade-required')) {
    return errorResponse(
      'PROVIDER_QUOTA_ERROR',
      'The transcript provider plan or credit allowance is currently unavailable. Please try again later.',
      503
    );
  }

  if (status === 403 || providerCode === 'forbidden') {
    return errorResponse(
      'TRANSCRIPT_FORBIDDEN',
      'This video cannot be accessed (it may be private, age-restricted, geo-restricted, or unavailable).',
      403
    );
  }

  if (status === 404 || providerCode === 'not-found') {
    return errorResponse(
      'TRANSCRIPT_UNAVAILABLE',
      'No retrievable transcript or matching public video was found for this YouTube URL.',
      404
    );
  }

  if (status === 429 || providerCode.includes('limit-exceeded')) {
    return errorResponse(
      'RATE_LIMITED',
      'The transcript provider rate limit or usage quota has been reached. Please wait and try again later.',
      429
    );
  }

  if (status === 400 || providerCode === 'invalid-request') {
    return errorResponse(
      'INVALID_URL',
      'The transcript provider rejected this YouTube URL. Double-check the link and try again.',
      400
    );
  }

  return errorResponse(
    'PROVIDER_ERROR',
    'The transcript provider encountered an error while retrieving captions. Please try again shortly.',
    502
  );
}

/**
 * Normalizes a Supadata /v1/transcript payload into VidForge's consistent internal shape.
 * Preserves authentic offsets/durations and language codes without inventing missing data.
 */
export function normalizeSupadataTranscript(
  payload: unknown,
  videoId: string,
  submittedUrl: string,
  canonicalUrl: string
): { ok: true; data: YouTubeTranscriptResponse } | { ok: false; code: 'MALFORMED_RESPONSE' | 'EMPTY_TRANSCRIPT'; message: string } {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      ok: false,
      code: 'MALFORMED_RESPONSE',
      message: 'Received a malformed transcript response from the provider.',
    };
  }

  const obj = payload as Record<string, unknown>;
  const language = sanitizeLanguageCode(obj.lang);
  const availableLanguages = Array.isArray(obj.availableLangs)
    ? Array.from(
        new Set(
          obj.availableLangs
            .map((entry) => sanitizeLanguageCode(entry))
            .filter((entry): entry is string => entry !== null)
        )
      )
    : [];

  const content = obj.content;
  const segments: TranscriptSegment[] = [];

  if (Array.isArray(content)) {
    for (const rawItem of content) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const item = rawItem as Record<string, unknown>;
      if (typeof item.text !== 'string') continue;

      const text = sanitizeSegmentText(item.text);
      if (!text) continue;

      const offsetMs = sanitizeOptionalNumber(item.offset);
      const durationMs = sanitizeOptionalNumber(item.duration);
      const startSeconds = offsetMs !== null ? offsetMs / 1000 : null;
      const endSeconds =
        startSeconds !== null && durationMs !== null && durationMs >= 0
          ? startSeconds + durationMs / 1000
          : null;

      segments.push({
        text,
        offsetMs,
        durationMs,
        timecode: startSeconds !== null ? formatDisplayTimecode(startSeconds) : null,
        startSeconds,
        endSeconds,
      });
    }
  } else if (typeof content === 'string') {
    const cleaned = sanitizeSegmentText(content);
    if (cleaned) {
      segments.push({
        text: cleaned,
        offsetMs: null,
        durationMs: null,
        timecode: null,
        startSeconds: null,
        endSeconds: null,
      });
    }
  } else {
    return {
      ok: false,
      code: 'MALFORMED_RESPONSE',
      message: 'The transcript provider returned an unexpected payload structure.',
    };
  }

  if (segments.length === 0) {
    return {
      ok: false,
      code: 'EMPTY_TRANSCRIPT',
      message: 'No readable transcript text was returned for this video.',
    };
  }

  const hasTimestamps = segments.some((seg) => seg.startSeconds !== null);
  const fullText = segments.map((seg) => seg.text).join(' ').trim();
  const wordCount = fullText ? fullText.split(/\s+/).filter(Boolean).length : 0;
  const charCount = fullText.length;

  return {
    ok: true,
    data: {
      videoId,
      videoUrl: submittedUrl,
      canonicalUrl,
      provider: 'supadata',
      mode: 'native',
      language,
      availableLanguages,
      hasTimestamps,
      segments,
      fullText,
      wordCount,
      charCount,
    },
  };
}

/**
 * Shared Web Standard Request -> Response handler for POST /api/youtube-transcript.
 * Used identically by Netlify Functions (production) and Vite dev middleware.
 */
export async function handleYouTubeTranscriptRequest(
  request: Request,
  options: TranscriptHandlerOptions
): Promise<Response> {
  if (request.method !== 'POST') {
    return errorResponse('METHOD_NOT_ALLOWED', 'Only POST requests are allowed.', 405);
  }

  const apiKey = options.supadataApiKey?.trim();
  if (!apiKey) {
    return errorResponse(
      'MISSING_CONFIG',
      'Transcript retrieval is temporarily unavailable because the server-side transcript provider is not configured.',
      503
    );
  }

  const contentType = (request.headers.get('content-type') || '').toLowerCase();
  if (contentType && !contentType.includes('application/json')) {
    return errorResponse(
      'INVALID_CONTENT_TYPE',
      'Content-Type must be application/json.',
      415
    );
  }

  let bodyText: string;
  try {
    bodyText = await request.text();
  } catch {
    return errorResponse('INVALID_INPUT', 'Unable to read request body.', 400);
  }

  if (new TextEncoder().encode(bodyText).byteLength > MAX_TRANSCRIPT_REQUEST_BYTES) {
    return errorResponse(
      'PAYLOAD_TOO_LARGE',
      'Request body exceeds the maximum allowed size.',
      413
    );
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(bodyText);
  } catch {
    return errorResponse('INVALID_INPUT', 'Request body must be valid JSON.', 400);
  }

  if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
    return errorResponse('INVALID_INPUT', 'Request body must be a JSON object.', 400);
  }

  const rawUrl = (parsedBody as { url?: unknown }).url;
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return errorResponse(
      'MISSING_INPUT',
      'Please enter a YouTube video URL.',
      400
    );
  }

  const trimmedUrl = rawUrl.trim();
  // Require a supported YouTube URL format rather than arbitrary text or non-YouTube domains
  const looksLikeBareId = /^[a-zA-Z0-9_-]{11}$/.test(trimmedUrl);
  if (looksLikeBareId) {
    return errorResponse(
      'INVALID_URL',
      'Please paste a full YouTube video URL (watch, youtu.be, shorts, live, or embed).',
      400
    );
  }

  const parsedInput = parseYouTubeVideoInput(trimmedUrl, null);
  if (!parsedInput.ok) {
    return errorResponse(parsedInput.code, parsedInput.message, 400);
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${parsedInput.videoId}`;
  const providerUrl = new URL(SUPADATA_TRANSCRIPT_ENDPOINT);
  providerUrl.searchParams.set('url', canonicalUrl);
  providerUrl.searchParams.set('mode', 'native');
  providerUrl.searchParams.set('text', 'false');

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? SUPADATA_TIMEOUT_MS;

  let upstream: Response;
  try {
    upstream = await fetchImpl(providerUrl.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'x-api-key': apiKey,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const isTimeout =
      err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    if (isTimeout) {
      return errorResponse(
        'TIMEOUT',
        'The transcript request timed out while waiting for the provider. Please try again.',
        504
      );
    }
    return errorResponse(
      'NETWORK_ERROR',
      'Network error while contacting the transcript provider. Please try again shortly.',
      502
    );
  }

  // Handle Supadata 206 ("transcript-unavailable") explicitly before upstream.ok check
  // because HTTP 206 satisfies response.ok === true in Fetch.
  if (upstream.status === 206) {
    let payload: unknown = null;
    try {
      const read = await readResponseTextWithLimit(upstream, MAX_PROVIDER_RESPONSE_BYTES);
      if (read.ok) payload = JSON.parse(read.text);
    } catch {
      payload = null;
    }
    return classifyProviderFailure(206, payload);
  }

  // Never automatically poll async AI transcription jobs under mode=native
  if (upstream.status === 202) {
    return errorResponse(
      'TRANSCRIPT_UNAVAILABLE',
      'No immediate native captions were available for this video. Automatic AI transcription is disabled to prevent unexpected usage.',
      404
    );
  }

  const readResult = await readResponseTextWithLimit(upstream, MAX_PROVIDER_RESPONSE_BYTES);
  if (!readResult.ok) {
    return errorResponse(
      'RESPONSE_TOO_LARGE',
      'The retrieved transcript exceeds the 2 MB response size limit.',
      502
    );
  }

  if (!upstream.ok) {
    let errPayload: unknown = null;
    try {
      errPayload = JSON.parse(readResult.text);
    } catch {
      errPayload = null;
    }
    return classifyProviderFailure(upstream.status, errPayload);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(readResult.text);
  } catch {
    return errorResponse(
      'MALFORMED_RESPONSE',
      'The transcript provider returned an unreadable response.',
      502
    );
  }

  const normalized = normalizeSupadataTranscript(
    payload,
    parsedInput.videoId,
    trimmedUrl,
    canonicalUrl
  );

  if (!normalized.ok) {
    const status = normalized.code === 'EMPTY_TRANSCRIPT' ? 404 : 502;
    return errorResponse(normalized.code, normalized.message, status);
  }

  return jsonResponse(normalized.data, 200);
}
