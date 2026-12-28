import { GoogleGenAI, MediaResolution } from '@google/genai';
import { createCorrelationId, logSafeDiagnostic } from './diagnostics.ts';
import { BASE_API_SECURITY_HEADERS, SENSITIVE_JSON_HEADERS } from './httpHeaders.ts';
import { readRequestTextWithByteLimit } from './securityGuard.ts';
import {
  fetchYouTubeVideoDuration,
  YouTubeDurationCheckResult,
} from './youtubeMetadata.ts';

export const MAX_TRANSCRIPT_BODY_BYTES = 4_096;
export const DEFAULT_MAX_TRANSCRIPT_VIDEO_SECONDS = 1_800; // 30 minutes
export const DEFAULT_TRANSCRIPT_TIMEOUT_MS = 50_000; // 50 seconds

const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);

const PROMPT_TRANSCRIPTION =
  'Transcribe all spoken words from this video word for word with [mm:ss] timestamps at the start of each speech segment (e.g., [00:00] First words spoken). Return ONLY the spoken words and timestamps. Do not include any summary, commentary, notes, or introduction.';

const JSON_HEADERS: Record<string, string> = {
  ...SENSITIVE_JSON_HEADERS,
};

function jsonErrorResponse(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: JSON_HEADERS,
  });
}

function parseBoundedInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    return fallback;
  }
  return parsed;
}

export function resolveMaxTranscriptVideoSeconds(
  env?: Record<string, string | undefined>
): number {
  return parseBoundedInt(
    env?.MAX_TRANSCRIPT_VIDEO_SECONDS,
    DEFAULT_MAX_TRANSCRIPT_VIDEO_SECONDS,
    60,
    7_200
  );
}

export function resolveTranscriptTimeoutMs(
  env?: Record<string, string | undefined>
): number {
  return parseBoundedInt(
    env?.TRANSCRIPT_TIMEOUT_MS,
    DEFAULT_TRANSCRIPT_TIMEOUT_MS,
    5_000,
    120_000
  );
}

function formatDurationLabel(totalSeconds: number): string {
  const safe = Math.max(1, Math.round(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  }
  if (mins > 0) {
    return secs > 0 ? `${mins}m ${secs}s` : `${mins} minutes`;
  }
  return `${secs}s`;
}

/**
 * Validates that an incoming URL belongs strictly to YouTube video, Shorts, or youtu.be,
 * and extracts the 11-character video ID.
 */
export function validateYouTubeVideoUrl(
  rawUrl: unknown
): { ok: true; videoId: string; canonicalUrl: string } | { ok: false; error: string } {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { ok: false, error: 'Please provide a YouTube video URL.' };
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length > 500) {
    return { ok: false, error: 'The provided URL is too long.' };
  }

  const withProtocol = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    return {
      ok: false,
      error: 'Please enter a valid YouTube video, Shorts, or youtu.be link.',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// URLs are supported.' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(hostname)) {
    return {
      ok: false,
      error: 'Unsupported link. Only YouTube video, Shorts, and youtu.be links are accepted.',
    };
  }

  let videoId: string | null = null;
  const segments = parsed.pathname.split('/').filter(Boolean);

  if (hostname === 'youtu.be') {
    videoId = segments[0] || null;
  } else if (parsed.pathname === '/watch') {
    videoId = parsed.searchParams.get('v');
  } else if (
    segments.length >= 2 &&
    ['shorts', 'embed', 'live', 'v'].includes(segments[0].toLowerCase())
  ) {
    videoId = segments[1];
  } else if (parsed.searchParams.has('v')) {
    videoId = parsed.searchParams.get('v');
  }

  if (!videoId || !YOUTUBE_ID_REGEX.test(videoId)) {
    return {
      ok: false,
      error: 'Could not find a valid 11-character YouTube video ID. Please check the URL.',
    };
  }

  return {
    ok: true,
    videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

/**
 * Maps upstream transcription errors into strictly neutral, provider-free user messages.
 * Never exposes provider names, model names, env var names, raw SDK messages, or stack traces.
 */
export function formatNeutralTranscriptError(err: unknown): {
  status: number;
  code: string;
  message: string;
} {
  const errName = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err || '');

  if (
    errName === 'TimeoutError' ||
    errName === 'AbortError' ||
    /timed?\s*out|timeout/i.test(msg)
  ) {
    return {
      status: 504,
      code: 'TRANSCRIPTION_TIMEOUT',
      message: 'Transcription timed out before finishing. Please try again.',
    };
  }

  if (
    msg.includes('403') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('Forbidden') ||
    msg.includes('API_KEY_INVALID')
  ) {
    if (msg.includes('API_KEY_INVALID')) {
      return {
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Transcription service is temporarily unavailable. Please try again later.',
      };
    }
    return {
      status: 403,
      code: 'VIDEO_UNAVAILABLE',
      message: 'This YouTube video is private, restricted, or unavailable for transcription.',
    };
  }

  if (msg.includes('404') || msg.includes('NOT_FOUND')) {
    return {
      status: 404,
      code: 'VIDEO_NOT_FOUND',
      message: 'The requested YouTube video could not be found. Please check the URL.',
    };
  }

  if (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    /quota|rate[_\s]?limit/i.test(msg)
  ) {
    return {
      status: 429,
      code: 'RATE_LIMITED',
      message: 'The transcription service is temporarily busy. Please wait a few seconds and try again.',
    };
  }

  return {
    status: 502,
    code: 'TRANSCRIPTION_FAILED',
    message: 'Unable to transcribe this video right now. Please try again.',
  };
}

export interface TranscriptChunk {
  text?: string;
}

export interface TranscriptRequestConfig {
  geminiApiKey?: string;
  youtubeApiKey?: string;
  env?: Record<string, string | undefined>;
  /** Optional external abort signal (e.g., from Node HTTP response close listener). */
  abortSignal?: AbortSignal;
  _testOverrides?: {
    fetchImpl?: typeof fetch;
    checkDuration?: (
      videoId: string,
      signal: AbortSignal
    ) => Promise<YouTubeDurationCheckResult>;
    createStream?: (
      canonicalUrl: string,
      apiKey: string,
      abortSignal: AbortSignal
    ) => Promise<AsyncIterable<TranscriptChunk>>;
  };
}

/**
 * Initiates streaming transcription via @google/genai Flash models with low media
 * resolution and AbortSignal propagation for timeout & client-disconnect cancellation.
 */
export async function createGeminiTranscriptStream(
  canonicalUrl: string,
  apiKey: string,
  abortSignal?: AbortSignal
): Promise<AsyncIterable<TranscriptChunk>> {
  const ai = new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const models = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
  let lastError: unknown = null;

  for (const model of models) {
    if (abortSignal?.aborted) {
      throw new DOMException('Request aborted', 'AbortError');
    }
    try {
      const responseStream = await ai.models.generateContentStream({
        model,
        contents: [
          { fileData: { fileUri: canonicalUrl, mimeType: 'video/mp4' } },
          { text: PROMPT_TRANSCRIPTION },
        ],
        config: {
          mediaResolution: MediaResolution.MEDIA_RESOLUTION_LOW,
          abortSignal,
        },
      });
      return responseStream;
    } catch (err: unknown) {
      lastError = err;
      if (abortSignal?.aborted) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err ?? '');
      if (
        msg.includes('403') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('404') ||
        msg.includes('API_KEY_INVALID')
      ) {
        throw err;
      }
    }
  }

  throw lastError || new Error('All candidate transcription models failed.');
}

function encodeNdjsonEvent(event: Record<string, unknown>, encoder: TextEncoder): Uint8Array {
  return encoder.encode(`${JSON.stringify(event)}\n`);
}

function nextChunkWithAbort(
  iterator: AsyncIterator<TranscriptChunk>,
  signal: AbortSignal
): Promise<IteratorResult<TranscriptChunk>> {
  if (signal.aborted) {
    return Promise.reject(
      signal.reason instanceof Error ? signal.reason : new DOMException('Request aborted', 'AbortError')
    );
  }
  return new Promise<IteratorResult<TranscriptChunk>>((resolve, reject) => {
    const onAbort = () => {
      reject(
        signal.reason instanceof Error ? signal.reason : new DOMException('Request aborted', 'AbortError')
      );
    };
    signal.addEventListener('abort', onAbort, { once: true });
    iterator.next().then(
      (result) => {
        signal.removeEventListener('abort', onAbort);
        resolve(result);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export async function handleTranscriptRequest(
  request: Request,
  config: TranscriptRequestConfig
): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonErrorResponse(405, 'METHOD_NOT_ALLOWED', 'Only POST requests are allowed.');
  }

  const readResult = await readRequestTextWithByteLimit(request, MAX_TRANSCRIPT_BODY_BYTES);
  if (!readResult.ok) {
    if (readResult.reason === 'too_large') {
      return jsonErrorResponse(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds the 4 KB limit.');
    }
    return jsonErrorResponse(400, 'INVALID_INPUT', 'Unable to read request body.');
  }

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(readResult.text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return jsonErrorResponse(400, 'INVALID_INPUT', 'Request body must be a JSON object.');
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonErrorResponse(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }

  const validation = validateYouTubeVideoUrl(body.url);
  if (!validation.ok) {
    return jsonErrorResponse(400, 'INVALID_URL', validation.error);
  }

  const geminiKey =
    config.geminiApiKey &&
    config.geminiApiKey.trim() &&
    config.geminiApiKey.trim() !== 'MY_GEMINI_API_KEY'
      ? config.geminiApiKey.trim()
      : '';

  if (!geminiKey) {
    return jsonErrorResponse(
      503,
      'SERVICE_UNAVAILABLE',
      'Transcription service is temporarily unavailable on the server.'
    );
  }

  const maxDurationSeconds = resolveMaxTranscriptVideoSeconds(config.env);
  const timeoutMs = resolveTranscriptTimeoutMs(config.env);
  const correlationId = createCorrelationId();

  const requestController = new AbortController();
  let timedOut = false;
  let clientDisconnected = false;

  const onClientAbort = () => {
    clientDisconnected = true;
    requestController.abort(new DOMException('Client disconnected', 'AbortError'));
  };

  if (request.signal?.aborted || config.abortSignal?.aborted) {
    onClientAbort();
    return jsonErrorResponse(499, 'REQUEST_CANCELLED', 'Request was cancelled.');
  }

  request.signal?.addEventListener('abort', onClientAbort, { once: true });
  config.abortSignal?.addEventListener('abort', onClientAbort, { once: true });

  const deadlineTimer = setTimeout(() => {
    timedOut = true;
    requestController.abort(new DOMException('Transcript deadline exceeded', 'TimeoutError'));
  }, timeoutMs);

  let cleanedUp = false;
  const cleanupAll = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    clearTimeout(deadlineTimer);
    request.signal?.removeEventListener('abort', onClientAbort);
    config.abortSignal?.removeEventListener('abort', onClientAbort);
  };

  // 1. Verify actual video duration before initiating upstream transcription
  let durationCheck: YouTubeDurationCheckResult;
  try {
    durationCheck = config._testOverrides?.checkDuration
      ? await config._testOverrides.checkDuration(validation.videoId, requestController.signal)
      : await fetchYouTubeVideoDuration(validation.videoId, config.youtubeApiKey, {
          fetchImpl: config._testOverrides?.fetchImpl,
          signal: requestController.signal,
          timeoutMs: Math.min(8_000, Math.max(2_000, timeoutMs - 2_000)),
        });
  } catch {
    cleanupAll();
    if (clientDisconnected) {
      return jsonErrorResponse(499, 'REQUEST_CANCELLED', 'Request was cancelled.');
    }
    if (timedOut) {
      return jsonErrorResponse(
        504,
        'TRANSCRIPTION_TIMEOUT',
        'Timed out while verifying video length. Please try again.'
      );
    }
    return jsonErrorResponse(
      503,
      'DURATION_UNAVAILABLE',
      'Unable to verify video duration right now. Please try again shortly.'
    );
  }

  if (clientDisconnected) {
    cleanupAll();
    return jsonErrorResponse(499, 'REQUEST_CANCELLED', 'Request was cancelled.');
  }

  if (timedOut) {
    cleanupAll();
    return jsonErrorResponse(
      504,
      'TRANSCRIPTION_TIMEOUT',
      'Timed out while verifying video length. Please try again.'
    );
  }

  if (!durationCheck.ok) {
    cleanupAll();
    return jsonErrorResponse(durationCheck.status, durationCheck.code, durationCheck.message);
  }

  if (durationCheck.durationSeconds > maxDurationSeconds) {
    cleanupAll();
    return jsonErrorResponse(
      422,
      'VIDEO_TOO_LONG',
      `This video is ${formatDurationLabel(durationCheck.durationSeconds)} long, which exceeds the maximum supported limit of ${formatDurationLabel(maxDurationSeconds)}.`
    );
  }

  // 2. Return HTTP 200 NDJSON stream headers immediately after validation & duration check
  // so Netlify's 20-second initial response-header deadline is never blocked by slow first-token latency.
  const encoder = new TextEncoder();
  let activeIterator: AsyncIterator<TranscriptChunk> | null = null;
  let streamClosed = false;
  let heartbeatTimer: ReturnType<typeof setTimeout> | null = null;

  const clearHeartbeat = () => {
    if (heartbeatTimer !== null) {
      clearTimeout(heartbeatTimer);
      heartbeatTimer = null;
    }
  };

  const closeUpstreamIterator = () => {
    if (!activeIterator) return;
    const it = activeIterator;
    activeIterator = null;
    try {
      const result = it.return?.();
      if (result && typeof result.then === 'function') {
        result.catch(() => {
          // Ignore upstream reader close errors
        });
      }
    } catch {
      // Ignore upstream reader close errors
    }
  };

  const emitEvent = (
    controller: ReadableStreamDefaultController<Uint8Array>,
    event: Record<string, unknown>
  ) => {
    if (streamClosed || clientDisconnected) return;
    try {
      controller.enqueue(encodeNdjsonEvent(event, encoder));
    } catch {
      // Controller may already be closed/cancelled
      streamClosed = true;
    }
  };

  const closeStream = (controller: ReadableStreamDefaultController<Uint8Array>) => {
    if (streamClosed) return;
    streamClosed = true;
    try {
      controller.close();
    } catch {
      // Already closed
    }
  };

  const readableStream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let emittedChunk = false;

      try {
        emitEvent(controller, {
          type: 'status',
          phase: 'accepted',
          message: 'Request accepted. Starting transcription...',
        });

        emitEvent(controller, {
          type: 'status',
          phase: 'processing',
          message: 'Processing video audio...',
        });

        heartbeatTimer = setTimeout(() => {
          heartbeatTimer = null;
          if (!emittedChunk && !streamClosed && !clientDisconnected && !timedOut) {
            emitEvent(controller, {
              type: 'status',
              phase: 'processing',
              message: 'Still processing your video. Please keep this page open...',
            });
          }
        }, 12_000);

        const responseStream = config._testOverrides?.createStream
          ? await config._testOverrides.createStream(
              validation.canonicalUrl,
              geminiKey,
              requestController.signal
            )
          : await createGeminiTranscriptStream(
              validation.canonicalUrl,
              geminiKey,
              requestController.signal
            );

        if (clientDisconnected || streamClosed) {
          clearHeartbeat();
          closeStream(controller);
          return;
        }

        if (timedOut) {
          clearHeartbeat();
          emitEvent(controller, {
            type: 'error',
            code: 'STREAM_TIMEOUT',
            message: 'Transcription timed out before finishing. Please try again.',
          });
          closeStream(controller);
          return;
        }

        activeIterator = responseStream[Symbol.asyncIterator]();

        while (!requestController.signal.aborted && !streamClosed) {
          const step = await nextChunkWithAbort(activeIterator, requestController.signal);
          if (step.done) break;
          if (step.value?.text) {
            if (!emittedChunk) {
              emittedChunk = true;
              clearHeartbeat();
            }
            emitEvent(controller, { type: 'chunk', text: step.value.text });
          }
        }

        clearHeartbeat();

        if (clientDisconnected || streamClosed) {
          closeUpstreamIterator();
          closeStream(controller);
          return;
        }

        if (timedOut) {
          closeUpstreamIterator();
          emitEvent(controller, {
            type: 'error',
            code: 'STREAM_TIMEOUT',
            message: 'Transcription timed out before finishing. Please try again.',
          });
          closeStream(controller);
          return;
        }

        if (!emittedChunk) {
          closeUpstreamIterator();
          emitEvent(controller, {
            type: 'error',
            code: 'EMPTY_TRANSCRIPT',
            message: 'No spoken words were detected in this video.',
          });
          closeStream(controller);
          return;
        }

        closeUpstreamIterator();
        emitEvent(controller, { type: 'complete' });
        closeStream(controller);
      } catch (err) {
        clearHeartbeat();
        closeUpstreamIterator();
        if (!clientDisconnected && !streamClosed) {
          const mapped = timedOut
            ? {
                status: 504,
                code: 'STREAM_TIMEOUT',
                message: 'Transcription timed out before finishing. Please try again.',
              }
            : formatNeutralTranscriptError(err);

          if (!timedOut) {
            logSafeDiagnostic('warn', 'transcript', 'Upstream transcription request failed', {
              correlationId,
              code: mapped.code,
              status: mapped.status,
            });
          }

          emitEvent(controller, {
            type: 'error',
            code: mapped.code,
            message: mapped.message,
          });
          closeStream(controller);
        }
      } finally {
        clearHeartbeat();
        closeUpstreamIterator();
        cleanupAll();
      }
    },
    cancel() {
      streamClosed = true;
      clearHeartbeat();
      onClientAbort();
      closeUpstreamIterator();
      cleanupAll();
    },
  });

  return new Response(readableStream, {
    status: 200,
    headers: {
      ...BASE_API_SECURITY_HEADERS,
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
    },
  });
}
