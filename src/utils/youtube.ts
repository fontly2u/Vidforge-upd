import { TranscriptLine } from '../types/index.ts';

/**
 * Extracts YouTube Video ID from any standard URL format:
 * - https://www.youtube.com/watch?v=dQw4w9WgXcQ
 * - https://youtu.be/dQw4w9WgXcQ
 * - https://www.youtube.com/embed/dQw4w9WgXcQ
 * - https://www.youtube.com/shorts/dQw4w9WgXcQ
 * - dQw4w9WgXcQ (direct ID)
 */
export function extractYouTubeId(url: string): string | null {
  if (!url) return null;
  const trimmed = url.trim();

  // If already an 11-char ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  // Regex covering standard, short, embed, shorts, and live formats
  const regex = /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?|live)\/|.*[?&]v=)|youtu\.be\/|youtube\.com\/shorts\/)([^"&?\/\s]{11})/i;
  const match = trimmed.match(regex);
  return match ? match[1] : null;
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

/**
 * Strictly validates a YouTube video URL (watch, youtu.be, shorts, live, embed).
 * Rejects unsupported hosts, arbitrary external URLs, and malformed video IDs.
 */
export function parseStrictYouTubeUrl(
  rawUrl: string
): { ok: true; videoId: string; canonicalUrl: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'Please paste a YouTube video URL first.' };
  }

  if (trimmed.length > 500) {
    return { ok: false, error: 'The URL is too long to be a valid YouTube video link.' };
  }

  if (YOUTUBE_VIDEO_ID_RE.test(trimmed)) {
    return {
      ok: false,
      error: 'Please paste a full YouTube video URL (watch, youtu.be, shorts, live, or embed).',
    };
  }

  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      ok: false,
      error: 'Invalid URL format. Paste a link like https://www.youtube.com/watch?v=... or https://youtu.be/...',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// YouTube URLs are supported.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return {
      ok: false,
      error: 'Unsupported host. Only youtube.com and youtu.be video links are accepted.',
    };
  }

  let videoId: string | null = null;
  const segments = parsed.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be') {
    videoId = segments[0] ?? null;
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

  if (!videoId || !YOUTUBE_VIDEO_ID_RE.test(videoId)) {
    return {
      ok: false,
      error: 'Could not find a valid 11-character YouTube video ID in that URL.',
    };
  }

  return {
    ok: true,
    videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

export interface ThumbnailOption {
  key: string;
  label: string;
  dimensions: string;
  url: string;
  isMaxRes?: boolean;
}

export function getThumbnailUrls(videoId: string): ThumbnailOption[] {
  return [
    {
      key: 'maxres',
      label: 'HD MaxRes (1080p / 720p)',
      dimensions: '1280 × 720 px',
      url: `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`,
      isMaxRes: true,
    },
    {
      key: 'sd',
      label: 'Standard Definition (SD)',
      dimensions: '640 × 480 px',
      url: `https://img.youtube.com/vi/${videoId}/sddefault.jpg`,
    },
    {
      key: 'hq',
      label: 'High Quality (HQ)',
      dimensions: '480 × 360 px',
      url: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
    },
    {
      key: 'mq',
      label: 'Medium Quality (MQ)',
      dimensions: '320 × 180 px',
      url: `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
    },
  ];
}

/**
 * Converts seconds to SRT timecode: 00:01:23,456
 */
export function formatSrtTime(seconds: number): string {
  const pad = (num: number, size: number) => ('000' + num).slice(-size);
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 1000);
  return `${pad(hrs, 2)}:${pad(mins, 2)}:${pad(secs, 2)},${pad(ms, 3)}`;
}

/**
 * Converts seconds to VTT timecode: 00:01:23.456
 */
export function formatVttTime(seconds: number): string {
  return formatSrtTime(seconds).replace(',', '.');
}

/**
 * Formats transcript lines to SRT subtitle string
 */
export function transcriptToSrt(lines: TranscriptLine[]): string {
  return lines
    .map((line, idx) => {
      const nextLine = lines[idx + 1];
      const startSec = line.seconds;
      const endSec = nextLine ? nextLine.seconds : startSec + 4;
      return `${idx + 1}\n${formatSrtTime(startSec)} --> ${formatSrtTime(endSec)}\n${line.text}\n`;
    })
    .join('\n');
}

/**
 * Formats transcript lines to WebVTT subtitle string
 */
export function transcriptToVtt(lines: TranscriptLine[]): string {
  const body = lines
    .map((line, idx) => {
      const nextLine = lines[idx + 1];
      const startSec = line.seconds;
      const endSec = nextLine ? nextLine.seconds : startSec + 4;
      return `${formatVttTime(startSec)} --> ${formatVttTime(endSec)}\n${line.text}\n`;
    })
    .join('\n');
  return `WEBVTT - VidForge Extracted Transcript\n\n${body}`;
}

/**
 * Formats transcript lines to plain text with or without timestamps
 */
export function transcriptToText(lines: TranscriptLine[], includeTimestamps = true): string {
  if (includeTimestamps) {
    return lines.map((l) => `[${l.timecode}] ${l.text}`).join('\n');
  }
  return lines.map((l) => l.text).join(' ');
}

/**
 * Downloads plain text file into user's browser
 */
export function downloadFile(content: string, filename: string, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Downloads a verified image directly via fetch -> Blob -> anchor download.
 * Never silently downloads HTTP error bodies or non-image responses.
 */
export async function downloadImage(
  imageUrl: string,
  filename: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetch(imageUrl);
    if (!res.ok) {
      return { ok: false, error: `Thumbnail is unavailable (HTTP ${res.status}).` };
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType && !contentType.startsWith('image/')) {
      return { ok: false, error: 'Server did not return a valid image file.' };
    }
    const blob = await res.blob();
    if (blob.size === 0) {
      return { ok: false, error: 'Downloaded image file was empty.' };
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Unable to download this thumbnail directly. Check your connection or use Copy Direct Image Link.',
    };
  }
}
