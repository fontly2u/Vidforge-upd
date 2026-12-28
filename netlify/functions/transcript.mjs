/**
 * Netlify Function: /api/transcript
 *
 * Transcribes YouTube videos word-for-word with [mm:ss] timestamps using the
 * Gemini API via @google/genai with low media resolution, streamed directly.
 *
 * Security: GEMINI_API_KEY is read strictly server-side from process.env.
 * URL Validation: Only YouTube video, Shorts, and youtu.be links are accepted.
 */
import { GoogleGenAI, MediaResolution } from '@google/genai';

export const config = {
  path: '/api/transcript',
};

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

/**
 * Validates that an incoming URL belongs strictly to YouTube video, Shorts, or youtu.be,
 * and extracts the 11-character video ID.
 */
export function validateYouTubeVideoUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { ok: false, error: 'Please provide a YouTube video URL.' };
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length > 500) {
    return { ok: false, error: 'The provided URL is too long.' };
  }

  // Prepend protocol if omitted
  const withProtocol = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed;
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

  let videoId = null;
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
 * Maps upstream Gemini errors into helpful user messages.
 */
export function formatGeminiErrorMessage(err) {
  const msg = err?.message || String(err || '');
  if (
    msg.includes('403') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('Forbidden')
  ) {
    return 'This YouTube video is private, restricted, or unavailable for transcription.';
  }
  if (msg.includes('404') || msg.includes('NOT_FOUND')) {
    return 'The requested YouTube video could not be found. Please check the URL.';
  }
  if (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('quota')
  ) {
    return 'Gemini API rate limit reached. Please wait a few seconds and try again.';
  }
  return 'Unable to transcribe this video with Gemini right now. Please try again.';
}

/**
 * Initiates streaming from Gemini with supported Flash models and low media resolution.
 */
export async function createGeminiTranscriptStream(canonicalUrl, apiKey) {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  // Current Flash models supporting video fileData
  const models = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
  let lastError = null;

  for (const model of models) {
    try {
      const responseStream = await ai.models.generateContentStream({
        model,
        contents: [
          { fileData: { fileUri: canonicalUrl, mimeType: 'video/mp4' } },
          { text: PROMPT_TRANSCRIPTION },
        ],
        config: {
          mediaResolution: MediaResolution.MEDIA_RESOLUTION_LOW,
        },
      });
      return responseStream;
    } catch (err) {
      lastError = err;
      const msg = err?.message || '';
      // Don't retry on permission denied or bad video
      if (
        msg.includes('403') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('404')
      ) {
        throw err;
      }
    }
  }

  throw lastError || new Error('All candidate Flash models failed.');
}

/**
 * Standard Netlify Function v2 entry point.
 */
export default async function handler(request) {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
    });
  }

  if (request.method !== 'POST') {
    return new Response(
      JSON.stringify({ error: { code: 'METHOD_NOT_ALLOWED', message: 'POST required' } }),
      {
        status: 405,
        headers: {
          'Content-Type': 'application/json',
          Allow: 'POST',
        },
      }
    );
  }

  let apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    try {
      const fs = await import('node:fs');
      if (fs.existsSync('.env.local')) {
        const envContent = fs.readFileSync('.env.local', 'utf8');
        const match = envContent.match(/^GEMINI_API_KEY=(.+)$/m);
        if (match && match[1]?.trim()) {
          apiKey = match[1].trim();
        }
      }
    } catch {
      // Ignore file read errors
    }
  }

  if (!apiKey || !apiKey.trim() || apiKey === 'MY_GEMINI_API_KEY') {
    return new Response(
      JSON.stringify({
        error: {
          code: 'MISSING_API_KEY',
          message: 'GEMINI_API_KEY is not configured on the server.',
        },
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(
      JSON.stringify({
        error: { code: 'INVALID_JSON', message: 'Invalid JSON request body.' },
      }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const validation = validateYouTubeVideoUrl(body?.url);
  if (!validation.ok) {
    return new Response(
      JSON.stringify({
        error: { code: 'INVALID_URL', message: validation.error },
      }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  let responseStream;
  try {
    responseStream = await createGeminiTranscriptStream(
      validation.canonicalUrl,
      apiKey
    );
  } catch (err) {
    const message = formatGeminiErrorMessage(err);
    const statusCode = err?.message?.includes('403') || err?.status === 403 ? 403 : 502;
    return new Response(
      JSON.stringify({
        error: { code: 'TRANSCRIPTION_FAILED', message },
      }),
      { status: statusCode, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const encoder = new TextEncoder();
  const readableStream = new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of responseStream) {
          if (chunk.text) {
            controller.enqueue(encoder.encode(chunk.text));
          }
        }
        controller.close();
      } catch (err) {
        const errorText = `\n[ERROR: ${formatGeminiErrorMessage(err)}]`;
        controller.enqueue(encoder.encode(errorText));
        controller.close();
      }
    },
  });

  return new Response(readableStream, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
