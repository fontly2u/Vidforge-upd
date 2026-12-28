export type TranscriptSourceFormat = 'txt' | 'srt' | 'vtt';

export interface ParsedTranscriptCue {
  /** Formatted timestamp string (e.g. "00:12" or "01:02:15"), or null when source has no timestamps. */
  timecode: string | null;
  /** Start time in seconds, or null when source has no timestamps. */
  startSeconds: number | null;
  /** End time in seconds, or null when source has no timestamps. */
  endSeconds: number | null;
  /** Cleaned subtitle/transcript text preserving meaningful punctuation. */
  text: string;
}

export interface ParsedTranscript {
  format: TranscriptSourceFormat;
  cues: ParsedTranscriptCue[];
  hasTimestamps: boolean;
  wordCount: number;
  charCount: number;
  duplicatesRemoved: number;
  emptyBlocksSkipped: number;
  warnings: string[];
}

export type ParseTranscriptResult =
  | { ok: true; data: ParsedTranscript }
  | { ok: false; error: string };

export const MAX_IMPORT_FILE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_TRANSCRIPT_TEXT_CHARS = 500_000;
export const ALLOWED_TRANSCRIPT_EXTENSIONS = ['.txt', '.srt', '.vtt'] as const;

const DISALLOWED_MIME_PREFIXES = ['image/', 'audio/', 'video/'];
const ALLOWED_EXACT_MIMES = new Set([
  '',
  'text/plain',
  'text/vtt',
  'text/srt',
  'text/x-srt',
  'application/x-subrip',
  'application/octet-stream',
]);

export function validateTranscriptFile(file: {
  name: string;
  size: number;
  type?: string;
}): { ok: true; format: TranscriptSourceFormat } | { ok: false; error: string } {
  const lowerName = file.name.trim().toLowerCase();
  const matchedExt = ALLOWED_TRANSCRIPT_EXTENSIONS.find((ext) => lowerName.endsWith(ext));

  if (!matchedExt) {
    return {
      ok: false,
      error: 'Unsupported file type. Please import a .txt, .srt, or .vtt file.',
    };
  }

  const mime = (file.type || '').trim().toLowerCase().split(';')[0];
  if (
    mime &&
    (DISALLOWED_MIME_PREFIXES.some((prefix) => mime.startsWith(prefix)) ||
      !ALLOWED_EXACT_MIMES.has(mime))
  ) {
    return {
      ok: false,
      error: `The selected file has an unexpected content type (${mime}). Please choose a plain text, SRT, or WebVTT file.`,
    };
  }

  if (file.size === 0) {
    return {
      ok: false,
      error: 'The selected file is empty. Please choose a file containing transcript text.',
    };
  }

  if (file.size > MAX_IMPORT_FILE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(2);
    return {
      ok: false,
      error: `This file is ${mb} MB, which exceeds the 2 MB limit for browser-side processing.`,
    };
  }

  const format: TranscriptSourceFormat =
    matchedExt === '.srt' ? 'srt' : matchedExt === '.vtt' ? 'vtt' : 'txt';
  return { ok: true, format };
}

function normalizeNewlines(raw: string): string {
  return raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function decodeBasicEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function cleanCaptionText(raw: string): string {
  const withoutTags = raw
    // Strip WebVTT voice/class/timestamp tags and common HTML formatting tags
    .replace(/<[^>]+>/g, ' ')
    // Strip SSA/ASS style override tags like {\an8}
    .replace(/\{\\[^}]*\}/g, ' ')
    // Remove control characters except newline/tab
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');

  return decodeBasicEntities(withoutTags)
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+([,.;!?])/g, '$1')
    .trim();
}

function cleanPlainTextLine(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export function formatDisplayTimecode(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function formatSrtTimestamp(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const hrs = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function formatVttTimestamp(seconds: number): string {
  return formatSrtTimestamp(seconds).replace(',', '.');
}

function parseTimestamp(token: string, mode: 'srt' | 'vtt'): number | null {
  const cleaned = token.trim();
  let hours = 0;
  let minutes = 0;
  let seconds = 0;
  let millis = 0;

  if (mode === 'srt') {
    const match = cleaned.match(/^(\d{1,3}):(\d{2}):(\d{2}),(\d{1,3})$/);
    if (!match) return null;
    hours = Number(match[1]);
    minutes = Number(match[2]);
    seconds = Number(match[3]);
    millis = Number(match[4].padEnd(3, '0'));
  } else {
    const full = cleaned.match(/^(\d{1,3}):(\d{2}):(\d{2})\.(\d{1,3})$/);
    const short = full ? null : cleaned.match(/^(\d{2}):(\d{2})\.(\d{1,3})$/);
    if (full) {
      hours = Number(full[1]);
      minutes = Number(full[2]);
      seconds = Number(full[3]);
      millis = Number(full[4].padEnd(3, '0'));
    } else if (short) {
      minutes = Number(short[1]);
      seconds = Number(short[2]);
      millis = Number(short[3].padEnd(3, '0'));
    } else {
      return null;
    }
  }

  if (minutes >= 60 || seconds >= 60) return null;
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

export function computeTranscriptStats(cues: ParsedTranscriptCue[]): {
  wordCount: number;
  charCount: number;
} {
  const joined = cues.map((c) => c.text).join(' ').trim();
  if (!joined) return { wordCount: 0, charCount: 0 };
  const wordCount = joined.split(/\s+/).filter(Boolean).length;
  return { wordCount, charCount: joined.length };
}

export function detectTranscriptFormat(raw: string): TranscriptSourceFormat {
  const normalized = normalizeNewlines(raw).trimStart();
  if (/^WEBVTT(?:[ \t]|$|-)/i.test(normalized)) {
    return 'vtt';
  }
  if (/^\d+\s*\n\d{1,3}:\d{2}:\d{2},\d{1,3}\s*-->/m.test(normalized)) {
    return 'srt';
  }
  if (/\d{1,3}:\d{2}:\d{2},\d{1,3}\s*-->\s*\d{1,3}:\d{2}:\d{2},\d{1,3}/.test(normalized)) {
    return 'srt';
  }
  if (/(?:\d{1,3}:)?\d{2}:\d{2}\.\d{1,3}\s*-->\s*(?:\d{1,3}:)?\d{2}:\d{2}\.\d{1,3}/.test(normalized)) {
    return 'vtt';
  }
  return 'txt';
}

export function parseSrtTranscript(raw: string): ParseTranscriptResult {
  const normalized = normalizeNewlines(raw).trim();
  if (!normalized) {
    return { ok: false, error: 'The SRT file is empty.' };
  }
  if (normalized.length > MAX_TRANSCRIPT_TEXT_CHARS) {
    return {
      ok: false,
      error: `This transcript exceeds the ${MAX_TRANSCRIPT_TEXT_CHARS.toLocaleString()}-character limit.`,
    };
  }

  const blocks = normalized.split(/\n{2,}/);
  const cues: ParsedTranscriptCue[] = [];
  let duplicatesRemoved = 0;
  let emptyBlocksSkipped = 0;
  let malformedCount = 0;

  for (const rawBlock of blocks) {
    const lines = rawBlock.split('\n').map((l) => l.trimEnd());
    if (lines.every((l) => !l.trim())) continue;

    // Optional cue index line on first line
    let timingIdx = 0;
    if (/^\d+$/.test(lines[0].trim()) && lines.length > 1) {
      timingIdx = 1;
    }

    const timingLine = lines[timingIdx]?.trim() || '';
    const arrowParts = timingLine.split('-->');
    if (arrowParts.length !== 2) {
      malformedCount += 1;
      continue;
    }

    const startSeconds = parseTimestamp(arrowParts[0], 'srt');
    // Strip optional trailing SRT position coordinates (e.g. X1:0 X2:100)
    const endToken = arrowParts[1].trim().split(/\s+/)[0] || '';
    const endSeconds = parseTimestamp(endToken, 'srt');

    if (startSeconds === null || endSeconds === null || endSeconds < startSeconds) {
      malformedCount += 1;
      continue;
    }

    const text = cleanCaptionText(lines.slice(timingIdx + 1).join('\n'));
    if (!text) {
      emptyBlocksSkipped += 1;
      continue;
    }

    const prev = cues[cues.length - 1];
    if (prev && prev.text.toLowerCase() === text.toLowerCase()) {
      // Extend previous cue's end time instead of duplicating scrolling captions
      if (prev.endSeconds !== null && endSeconds > prev.endSeconds) {
        prev.endSeconds = endSeconds;
      }
      duplicatesRemoved += 1;
      continue;
    }

    cues.push({
      timecode: formatDisplayTimecode(startSeconds),
      startSeconds,
      endSeconds,
      text,
    });
  }

  if (cues.length === 0) {
    return {
      ok: false,
      error:
        'Could not parse any valid SRT subtitle cues. Verify that blocks use standard "HH:MM:SS,mmm --> HH:MM:SS,mmm" timestamps with comma milliseconds.',
    };
  }

  const warnings: string[] = [];
  if (malformedCount > 0) {
    warnings.push(
      `Skipped ${malformedCount} malformed subtitle ${malformedCount === 1 ? 'block' : 'blocks'}.`
    );
  }
  if (duplicatesRemoved > 0) {
    warnings.push(
      `Merged ${duplicatesRemoved} duplicate consecutive ${duplicatesRemoved === 1 ? 'caption' : 'captions'}.`
    );
  }
  if (emptyBlocksSkipped > 0) {
    warnings.push(
      `Removed ${emptyBlocksSkipped} empty subtitle ${emptyBlocksSkipped === 1 ? 'block' : 'blocks'}.`
    );
  }

  const { wordCount, charCount } = computeTranscriptStats(cues);
  return {
    ok: true,
    data: {
      format: 'srt',
      cues,
      hasTimestamps: true,
      wordCount,
      charCount,
      duplicatesRemoved,
      emptyBlocksSkipped,
      warnings,
    },
  };
}

export function parseVttTranscript(raw: string): ParseTranscriptResult {
  const normalized = normalizeNewlines(raw).trim();
  if (!normalized) {
    return { ok: false, error: 'The WebVTT file is empty.' };
  }
  if (normalized.length > MAX_TRANSCRIPT_TEXT_CHARS) {
    return {
      ok: false,
      error: `This transcript exceeds the ${MAX_TRANSCRIPT_TEXT_CHARS.toLocaleString()}-character limit.`,
    };
  }

  const blocks = normalized.split(/\n{2,}/);
  const firstLine = blocks[0]?.split('\n')[0]?.trim() || '';
  if (!/^WEBVTT(?:[ \t]|$|-)/i.test(firstLine)) {
    return {
      ok: false,
      error: 'Invalid WebVTT file: missing required "WEBVTT" header on the first line.',
    };
  }

  const cues: ParsedTranscriptCue[] = [];
  let duplicatesRemoved = 0;
  let emptyBlocksSkipped = 0;
  let malformedCount = 0;

  for (let i = 1; i < blocks.length; i++) {
    const rawBlock = blocks[i];
    const lines = rawBlock.split('\n').map((l) => l.trimEnd());
    if (lines.every((l) => !l.trim())) continue;

    const firstTrimmed = lines[0].trim();
    // Skip WebVTT NOTE comments, STYLE blocks, and REGION metadata blocks
    if (/^(NOTE(?:\s|$)|STYLE\s*$|REGION\s*$)/i.test(firstTrimmed)) {
      continue;
    }

    // Optional cue identifier line before timing line
    let timingIdx = 0;
    if (!firstTrimmed.includes('-->') && lines.length > 1 && lines[1].includes('-->')) {
      timingIdx = 1;
    }

    const timingLine = lines[timingIdx]?.trim() || '';
    const arrowParts = timingLine.split('-->');
    if (arrowParts.length !== 2) {
      malformedCount += 1;
      continue;
    }

    const startSeconds = parseTimestamp(arrowParts[0], 'vtt');
    // Strip trailing cue settings (e.g. align:start position:0%)
    const endToken = arrowParts[1].trim().split(/\s+/)[0] || '';
    const endSeconds = parseTimestamp(endToken, 'vtt');

    if (startSeconds === null || endSeconds === null || endSeconds < startSeconds) {
      malformedCount += 1;
      continue;
    }

    const text = cleanCaptionText(lines.slice(timingIdx + 1).join('\n'));
    if (!text) {
      emptyBlocksSkipped += 1;
      continue;
    }

    const prev = cues[cues.length - 1];
    if (prev && prev.text.toLowerCase() === text.toLowerCase()) {
      if (prev.endSeconds !== null && endSeconds > prev.endSeconds) {
        prev.endSeconds = endSeconds;
      }
      duplicatesRemoved += 1;
      continue;
    }

    cues.push({
      timecode: formatDisplayTimecode(startSeconds),
      startSeconds,
      endSeconds,
      text,
    });
  }

  if (cues.length === 0) {
    return {
      ok: false,
      error:
        'Could not parse any valid WebVTT cues. Verify that cue lines use "MM:SS.mmm --> MM:SS.mmm" or "HH:MM:SS.mmm --> HH:MM:SS.mmm" timestamps.',
    };
  }

  const warnings: string[] = [];
  if (malformedCount > 0) {
    warnings.push(
      `Skipped ${malformedCount} malformed cue ${malformedCount === 1 ? 'block' : 'blocks'}.`
    );
  }
  if (duplicatesRemoved > 0) {
    warnings.push(
      `Merged ${duplicatesRemoved} duplicate consecutive ${duplicatesRemoved === 1 ? 'caption' : 'captions'}.`
    );
  }
  if (emptyBlocksSkipped > 0) {
    warnings.push(
      `Removed ${emptyBlocksSkipped} empty cue ${emptyBlocksSkipped === 1 ? 'block' : 'blocks'}.`
    );
  }

  const { wordCount, charCount } = computeTranscriptStats(cues);
  return {
    ok: true,
    data: {
      format: 'vtt',
      cues,
      hasTimestamps: true,
      wordCount,
      charCount,
      duplicatesRemoved,
      emptyBlocksSkipped,
      warnings,
    },
  };
}

export function parsePlainTextTranscript(raw: string): ParseTranscriptResult {
  const normalized = normalizeNewlines(raw);
  if (!normalized.trim()) {
    return { ok: false, error: 'Please paste or import non-empty transcript text.' };
  }
  if (normalized.length > MAX_TRANSCRIPT_TEXT_CHARS) {
    return {
      ok: false,
      error: `This transcript exceeds the ${MAX_TRANSCRIPT_TEXT_CHARS.toLocaleString()}-character limit.`,
    };
  }

  const rawLines = normalized.split('\n');
  const cues: ParsedTranscriptCue[] = [];
  let emptyBlocksSkipped = 0;

  for (const rawLine of rawLines) {
    const cleaned = cleanPlainTextLine(rawLine);
    if (!cleaned) {
      emptyBlocksSkipped += 1;
      continue;
    }
    // Never invent timestamps for plain text transcripts
    cues.push({
      timecode: null,
      startSeconds: null,
      endSeconds: null,
      text: cleaned,
    });
  }

  if (cues.length === 0) {
    return { ok: false, error: 'The provided text contains no readable transcript lines.' };
  }

  const { wordCount, charCount } = computeTranscriptStats(cues);
  return {
    ok: true,
    data: {
      format: 'txt',
      cues,
      hasTimestamps: false,
      wordCount,
      charCount,
      duplicatesRemoved: 0,
      emptyBlocksSkipped,
      warnings: [],
    },
  };
}

export function parseTranscriptInput(
  raw: string,
  explicitFormat?: TranscriptSourceFormat
): ParseTranscriptResult {
  const format = explicitFormat ?? detectTranscriptFormat(raw);
  if (format === 'srt') return parseSrtTranscript(raw);
  if (format === 'vtt') return parseVttTranscript(raw);
  return parsePlainTextTranscript(raw);
}

export function cuesToText(cues: ParsedTranscriptCue[], includeTimestamps: boolean): string {
  return cues
    .map((cue) => {
      if (includeTimestamps && cue.timecode) {
        return `[${cue.timecode}] ${cue.text}`;
      }
      return cue.text;
    })
    .join('\n');
}

export function cuesToSrt(cues: ParsedTranscriptCue[]): string | null {
  if (cues.length === 0) return null;
  if (cues.some((c) => c.startSeconds === null)) return null;

  return cues
    .map((cue, idx) => {
      const startSec = cue.startSeconds as number;
      const nextStart = cues[idx + 1]?.startSeconds ?? null;
      const endSec =
        cue.endSeconds !== null && cue.endSeconds > startSec
          ? cue.endSeconds
          : nextStart !== null && nextStart > startSec
            ? nextStart
            : startSec + 3;
      return `${idx + 1}\n${formatSrtTimestamp(startSec)} --> ${formatSrtTimestamp(endSec)}\n${cue.text}\n`;
    })
    .join('\n');
}

export function cuesToVtt(cues: ParsedTranscriptCue[]): string | null {
  if (cues.length === 0) return null;
  if (cues.some((c) => c.startSeconds === null)) return null;

  const body = cues
    .map((cue, idx) => {
      const startSec = cue.startSeconds as number;
      const nextStart = cues[idx + 1]?.startSeconds ?? null;
      const endSec =
        cue.endSeconds !== null && cue.endSeconds > startSec
          ? cue.endSeconds
          : nextStart !== null && nextStart > startSec
            ? nextStart
            : startSec + 3;
      return `${formatVttTimestamp(startSec)} --> ${formatVttTimestamp(endSec)}\n${cue.text}\n`;
    })
    .join('\n');

  return `WEBVTT\n\n${body}`;
}

export function countQueryMatches(text: string, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const hay = text.toLowerCase();
  let count = 0;
  let pos = 0;
  while (pos < hay.length) {
    const found = hay.indexOf(q, pos);
    if (found === -1) break;
    count += 1;
    pos = found + q.length;
  }
  return count;
}
