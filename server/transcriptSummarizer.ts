import {
  BUFFERED_ROUTE_MAX_TOTAL_MS,
  createAiExecutionBudget,
  DEFAULT_PROVIDER_TIMEOUT_MS,
  executeWithAiFailover,
  GEMINI_MODEL,
  GROQ_MODEL,
  stripJsonFences,
  UNTRUSTED_INPUT_SECURITY_RULE,
  wrapUntrustedInput,
} from './aiProvider.ts';
import { BASE_API_SECURITY_HEADERS, SENSITIVE_JSON_HEADERS } from './httpHeaders.ts';
import type { ModelRoutingPolicy } from './modelRegistry.ts';
import { readRequestTextWithByteLimit } from './securityGuard.ts';

export { GEMINI_MODEL, GROQ_MODEL };

export const MIN_TRANSCRIPT_CHARS = 30;
export const SINGLE_PASS_MAX_CHARS = 12_000;
export const CHUNK_TARGET_CHARS = 10_000;
export const MAX_CHUNKS = 5;
export const MAX_TRANSCRIPT_CHARS = 48_000;
export const MAX_SUMMARIZE_BODY_BYTES = 200_000;
export const DEFAULT_SUMMARIZE_MAX_TOTAL_MS = 24_000;
export const DEFAULT_SUMMARIZE_MAX_MODEL_CALLS = 8;

export interface DetailedSection {
  heading: string;
  content: string;
}

export interface ChapterItem {
  timestamp: string | null;
  title: string;
  description: string;
}

export interface TranscriptSummaryData {
  centralSubject: string;
  keyPoints: string[];
  short: string;
  detailed: DetailedSection[];
  takeaways: string[];
  chapters: ChapterItem[];
}

export interface TranscriptSummaryResponse extends TranscriptSummaryData {
  timestampsAvailable: boolean;
  chunked: boolean;
  chunksProcessed: number;
}

export type SummarizeErrorCode =
  | 'METHOD_NOT_ALLOWED'
  | 'INVALID_INPUT'
  | 'PAYLOAD_TOO_LARGE'
  | 'TRANSCRIPT_TOO_LONG'
  | 'MISSING_CONFIG'
  | 'PROVIDER_RATE_LIMIT'
  | 'PROVIDER_TIMEOUT'
  | 'PROVIDER_ERROR'
  | 'INVALID_MODEL_OUTPUT'
  | 'REQUEST_CANCELLED';

export interface SummarizeErrorBody {
  error: {
    code: SummarizeErrorCode;
    message: string;
  };
}

export interface SummarizeConfig {
  geminiApiKey?: string;
  groqApiKey?: string;
  routingPolicy?: ModelRoutingPolicy;
  env?: Record<string, string | undefined>;
  maxTotalMs?: number;
  maxModelCalls?: number;
  /** Optional dependency injection hooks used strictly for automated unit tests. */
  _testOverrides?: {
    callGemini?: (systemInstruction: string, userPrompt: string, apiKey: string) => Promise<string>;
    callGroq?: (systemInstruction: string, userPrompt: string, apiKey: string) => Promise<string>;
  };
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

export function resolveSummarizeMaxTotalMs(
  env?: Record<string, string | undefined>,
  explicitOverride?: number
): number {
  if (typeof explicitOverride === 'number' && Number.isFinite(explicitOverride) && explicitOverride >= 500) {
    return Math.min(90_000, Math.round(explicitOverride));
  }
  return parseBoundedInt(env?.SUMMARIZE_MAX_TOTAL_MS, DEFAULT_SUMMARIZE_MAX_TOTAL_MS, 5_000, 90_000);
}

export function resolveSummarizeMaxModelCalls(
  env?: Record<string, string | undefined>,
  explicitOverride?: number
): number {
  if (typeof explicitOverride === 'number' && Number.isFinite(explicitOverride) && explicitOverride >= 1) {
    return Math.min(16, Math.round(explicitOverride));
  }
  return parseBoundedInt(env?.SUMMARIZE_MAX_MODEL_CALLS, DEFAULT_SUMMARIZE_MAX_MODEL_CALLS, 2, 16);
}

const JSON_HEADERS = {
  ...SENSITIVE_JSON_HEADERS,
};

function jsonResponse(body: TranscriptSummaryResponse | SummarizeErrorBody, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function errorResponse(code: SummarizeErrorCode, message: string, status: number): Response {
  return jsonResponse({ error: { code, message } }, status);
}

const TIMESTAMP_GLOBAL_RE = /(?:\[\s*)?(\b\d{1,2}:\d{2}(?::\d{2})?\b)(?:\s*\])?/g;
const ANY_TIMESTAMP_RE = /\b\d{1,2}:\d{2}(?::\d{2})?\b/;

/**
 * Normalizes a timestamp token like "00:01:25" -> "1:25" or "01:05" -> "01:05"
 * for reliable comparison against timestamps actually present in the transcript.
 */
function normalizeTimestampKey(ts: string): string {
  const parts = ts
    .trim()
    .replace(/[[\]]/g, '')
    .split(':')
    .map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return '';
  if (parts.length === 3) {
    const [h, m, s] = parts;
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  }
  if (parts.length === 2) {
    const [m, s] = parts;
    return `${m}:${String(s).padStart(2, '0')}`;
  }
  return '';
}

function formatCanonicalTimestamp(ts: string): string {
  const parts = ts
    .trim()
    .replace(/[[\]]/g, '')
    .split(':')
    .map((p) => Number(p));
  if (parts.length === 3 && parts[0] > 0) {
    return `${String(parts[0]).padStart(2, '0')}:${String(parts[1]).padStart(2, '0')}:${String(parts[2]).padStart(2, '0')}`;
  }
  if (parts.length === 3) {
    return `${String(parts[1]).padStart(2, '0')}:${String(parts[2]).padStart(2, '0')}`;
  }
  if (parts.length === 2) {
    return `${String(parts[0]).padStart(2, '0')}:${String(parts[1]).padStart(2, '0')}`;
  }
  return ts.trim();
}

export function extractTranscriptTimestamps(transcript: string): Set<string> {
  const found = new Set<string>();
  let match: RegExpExecArray | null;
  TIMESTAMP_GLOBAL_RE.lastIndex = 0;
  while ((match = TIMESTAMP_GLOBAL_RE.exec(transcript)) !== null) {
    const key = normalizeTimestampKey(match[1]);
    if (key) found.add(key);
  }
  return found;
}

/**
 * Splits a long transcript cleanly on line/paragraph boundaries (never mid-word
 * or mid-timestamp) while preserving original order.
 */
export function chunkTranscript(transcript: string, maxChunkChars = CHUNK_TARGET_CHARS): string[] {
  const normalized = transcript.replace(/\r\n/g, '\n').trim();
  if (normalized.length <= maxChunkChars) return [normalized];

  const lines = normalized.split('\n');
  const chunks: string[] = [];
  let current = '';

  const pushCurrent = () => {
    const trimmed = current.trim();
    if (trimmed) chunks.push(trimmed);
    current = '';
  };

  for (const rawLine of lines) {
    const line = rawLine;
    // Handle a single ultra-long line without newlines by splitting on sentence/space boundaries
    if (line.length > maxChunkChars) {
      pushCurrent();
      let remaining = line;
      while (remaining.length > maxChunkChars) {
        let cut = remaining.lastIndexOf('. ', maxChunkChars);
        if (cut < maxChunkChars * 0.5) cut = remaining.lastIndexOf(' ', maxChunkChars);
        if (cut < maxChunkChars * 0.5) cut = maxChunkChars;
        chunks.push(remaining.slice(0, cut + 1).trim());
        remaining = remaining.slice(cut + 1).trim();
      }
      if (remaining) current = remaining;
      continue;
    }

    const candidateLen = current.length === 0 ? line.length : current.length + 1 + line.length;
    if (candidateLen > maxChunkChars) {
      pushCurrent();
      current = line;
    } else {
      current = current.length === 0 ? line : `${current}\n${line}`;
    }
  }

  pushCurrent();
  return chunks;
}

const FINAL_SUMMARY_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    centralSubject: {
      type: 'string',
      description: 'Concise 1-sentence statement of the central topic of the transcript.',
    },
    keyPoints: {
      type: 'array',
      items: { type: 'string' },
      description: '5 to 8 distinct, factual key points preserving names, numbers, and core ideas.',
    },
    short: {
      type: 'string',
      description: 'Concise 2 to 4 sentence summary covering the entire transcript accurately.',
    },
    detailed: {
      type: 'array',
      description: '3 to 7 structured sections explaining important arguments and supporting details.',
      items: {
        type: 'object',
        properties: {
          heading: { type: 'string' },
          content: { type: 'string' },
        },
        required: ['heading', 'content'],
      },
    },
    takeaways: {
      type: 'array',
      items: { type: 'string' },
      description: '3 to 7 actionable lessons, conclusions, or recommendations explicitly supported by the transcript.',
    },
    chapters: {
      type: 'array',
      description: '3 to 8 ordered chapters. Only use exact timestamps present in the transcript; use null if no timestamps exist.',
      items: {
        type: 'object',
        properties: {
          timestamp: { type: ['string', 'null'] },
          title: { type: 'string' },
          description: { type: 'string' },
        },
        required: ['timestamp', 'title', 'description'],
      },
    },
  },
  required: ['centralSubject', 'keyPoints', 'short', 'detailed', 'takeaways', 'chapters'],
};

const CHUNK_DIGEST_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    sectionFocus: { type: 'string' },
    factsAndPoints: {
      type: 'array',
      items: { type: 'string' },
    },
    takeaways: {
      type: 'array',
      items: { type: 'string' },
    },
    markers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          timestamp: { type: ['string', 'null'] },
          label: { type: 'string' },
          summary: { type: 'string' },
        },
        required: ['timestamp', 'label', 'summary'],
      },
    },
  },
  required: ['sectionFocus', 'factsAndPoints', 'takeaways', 'markers'],
};

interface ChunkDigest {
  sectionFocus: string;
  factsAndPoints: string[];
  takeaways: string[];
  markers: Array<{ timestamp: string | null; label: string; summary: string }>;
}

function asCleanString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n/g, '\n').trim().slice(0, maxLen);
}

function buildChunkSystemInstruction(hasTimestamps: boolean): string {
  const tsInstruction = hasTimestamps
    ? 'Preserve EXACT timestamps verbatim from the transcript text for `markers[].timestamp`. Never invent or alter a timestamp.'
    : 'This transcript contains NO timestamps. Set every `markers[].timestamp` to `null`. Never invent timestamps.';

  return [
    'You are an accurate transcript analyst extracting a lossless structured digest for one sequential chunk of a longer transcript.',
    UNTRUSTED_INPUT_SECURITY_RULE,
    'Keep every important name, number, statistic, argument, step, recipe measurement, date, or conclusion found in this chunk.',
    'Do NOT add outside knowledge, opinions, or unsupported claims. Do NOT repeat the same point.',
    tsInstruction,
    '',
    'Return ONLY a valid JSON object matching this exact camelCase shape:',
    '{',
    '  "sectionFocus": "string",',
    '  "factsAndPoints": ["string"],',
    '  "takeaways": ["string"],',
    '  "markers": [{ "timestamp": "MM:SS or null", "label": "string", "summary": "string" }]',
    '}',
  ].join('\n');
}

function buildFinalSystemInstruction(hasTimestamps: boolean, isSynthesized: boolean): string {
  const tsRule = hasTimestamps
    ? 'The transcript includes real timestamps. For every chapter in `chapters`, set `timestamp` to an EXACT timestamp copied verbatim from the provided transcript/markers (e.g. "00:00", "01:45"). Do NOT invent, round, or interpolate timestamps.'
    : 'The transcript contains NO timestamps. You MUST set `timestamp` to `null` for EVERY item in `chapters`. NEVER invent "00:00", "01:30", or any timecode.';

  const sourceLabel = isSynthesized
    ? 'ordered section digests extracted from the entire long transcript'
    : 'the complete transcript supplied by the user';

  return [
    `You are an expert editorial summarizer analyzing ${sourceLabel}.`,
    'Your job is to produce an accurate, faithful, readable, multi-format summary strictly grounded in the provided text.',
    '',
    UNTRUSTED_INPUT_SECURITY_RULE,
    '',
    'STRICT ACCURACY RULES:',
    '1. Understand the whole text first and identify its real central subject.',
    '2. Preserve important names, numbers, dates, measurements, technical terms, and specific facts accurately.',
    '3. Distinguish major arguments/steps from minor passing examples.',
    '4. Never introduce outside facts, speculation, fake statistics, or claims absent from the transcript.',
    '5. Avoid repeating the same idea across bullets or sections.',
    `6. ${tsRule}`,
    '',
    'REQUIRED FIELDS:',
    '- `centralSubject`: 1 crisp sentence stating what the transcript is actually about.',
    '- `keyPoints`: 5 to 8 distinct, substantive bullet strings (no leading bullet characters).',
    '- `short`: A concise, clear 2 to 4 sentence summary of the entire transcript.',
    '- `detailed`: 3 to 7 ordered `{ heading, content }` sections covering the main arcs and supporting details thoroughly.',
    '- `takeaways`: 3 to 7 actionable lessons, conclusions, or recommendations actually supported by the transcript.',
    '- `chapters`: 3 to 8 ordered `{ timestamp, title, description }` entries reflecting real transitions in the transcript.',
    '',
    'Return ONLY a single valid JSON object matching this EXACT camelCase structure (no markdown fences, no commentary):',
    '{',
    '  "centralSubject": "string",',
    '  "keyPoints": ["string"],',
    '  "short": "string",',
    '  "detailed": [{ "heading": "string", "content": "string" }],',
    '  "takeaways": ["string"],',
    '  "chapters": [{ "timestamp": "MM:SS or null", "title": "string", "description": "string" }]',
    '}',
  ].join('\n');
}

function validateChunkDigest(
  rawText: string,
  allowedTimestamps: Set<string>
): { ok: true; data: ChunkDigest } | { ok: false; reason: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonFences(rawText));
  } catch {
    return { ok: false, reason: 'Chunk digest was not valid JSON.' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: 'Chunk digest root must be an object.' };
  }

  const root = parsed as Record<string, unknown>;
  const sectionFocus = asCleanString(root.sectionFocus, 400);
  const factsAndPoints = Array.isArray(root.factsAndPoints)
    ? root.factsAndPoints.map((x) => asCleanString(x, 400)).filter(Boolean).slice(0, 12)
    : [];
  const takeaways = Array.isArray(root.takeaways)
    ? root.takeaways.map((x) => asCleanString(x, 350)).filter(Boolean).slice(0, 8)
    : [];

  if (!sectionFocus || factsAndPoints.length < 1) {
    return { ok: false, reason: 'Chunk digest is missing focus or points.' };
  }

  const markers: ChunkDigest['markers'] = [];
  if (Array.isArray(root.markers)) {
    for (const m of root.markers.slice(0, 6)) {
      if (!m || typeof m !== 'object') continue;
      const item = m as Record<string, unknown>;
      const label = asCleanString(item.label, 120);
      const summary = asCleanString(item.summary, 300);
      if (!label) continue;
      let timestamp: string | null = null;
      if (allowedTimestamps.size > 0 && typeof item.timestamp === 'string' && item.timestamp.trim()) {
        const key = normalizeTimestampKey(item.timestamp);
        if (key && allowedTimestamps.has(key)) {
          timestamp = formatCanonicalTimestamp(item.timestamp);
        }
      }
      markers.push({ timestamp, label, summary });
    }
  }

  return { ok: true, data: { sectionFocus, factsAndPoints, takeaways, markers } };
}

function normalizeStringList(raw: unknown, min: number, max: number, maxLen: number): string[] | null {
  if (!Array.isArray(raw)) return null;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const cleaned = asCleanString(item, maxLen).replace(/^[•\-*]\s+/, '').trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
  }
  if (out.length < min) return null;
  return out.slice(0, max);
}

export function validateFinalSummary(
  rawText: string,
  allowedTimestamps: Set<string>,
  hasTimestamps: boolean
): { ok: true; data: TranscriptSummaryData } | { ok: false; reason: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonFences(rawText));
  } catch {
    return { ok: false, reason: 'Summary output was not valid JSON.' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: 'Summary output root must be a JSON object.' };
  }

  const root = parsed as Record<string, unknown>;
  const centralSubject = asCleanString(root.centralSubject, 400);
  if (!centralSubject || centralSubject.length < 6) {
    return { ok: false, reason: 'Missing central subject.' };
  }

  const keyPoints = normalizeStringList(root.keyPoints, 3, 10, 450);
  if (!keyPoints) {
    return { ok: false, reason: 'Key points list is missing or has too few items.' };
  }

  const short = asCleanString(root.short, 1400);
  if (!short || short.length < 40) {
    return { ok: false, reason: 'Short summary is missing or too brief.' };
  }

  const detailed: DetailedSection[] = [];
  if (!Array.isArray(root.detailed)) {
    return { ok: false, reason: 'Detailed summary must be an array of sections.' };
  }
  for (const sec of root.detailed.slice(0, 8)) {
    if (typeof sec === 'string' && sec.trim().length > 15) {
      detailed.push({
        heading: `Section ${detailed.length + 1}`,
        content: asCleanString(sec, 1200),
      });
      continue;
    }
    if (!sec || typeof sec !== 'object' || Array.isArray(sec)) continue;
    const s = sec as Record<string, unknown>;
    const heading = asCleanString(s.heading, 140);
    const content = asCleanString(s.content, 1200);
    if (heading && content && content.length >= 15) {
      detailed.push({ heading, content });
    }
  }
  if (detailed.length < 2) {
    return { ok: false, reason: 'Detailed summary needs at least 2 complete sections.' };
  }

  const takeaways = normalizeStringList(root.takeaways, 2, 8, 400);
  if (!takeaways) {
    return { ok: false, reason: 'Takeaways list is missing or has too few items.' };
  }

  if (!Array.isArray(root.chapters) || root.chapters.length < 2) {
    return { ok: false, reason: 'Chapters array is missing or has too few sections.' };
  }

  const chapters: ChapterItem[] = [];
  for (const ch of root.chapters.slice(0, 10)) {
    if (!ch || typeof ch !== 'object' || Array.isArray(ch)) {
      return { ok: false, reason: 'Invalid chapter entry.' };
    }
    const c = ch as Record<string, unknown>;
    const title = asCleanString(c.title, 140);
    const description = asCleanString(c.description, 400);
    if (!title || !description) continue;

    if (!hasTimestamps) {
      if (typeof c.timestamp === 'string' && ANY_TIMESTAMP_RE.test(c.timestamp)) {
        return { ok: false, reason: 'Model invented a chapter timestamp when the transcript has none.' };
      }
      chapters.push({ timestamp: null, title, description });
    } else {
      if (typeof c.timestamp !== 'string' || !c.timestamp.trim()) {
        chapters.push({ timestamp: null, title, description });
        continue;
      }
      const key = normalizeTimestampKey(c.timestamp);
      if (!key || !allowedTimestamps.has(key)) {
        return {
          ok: false,
          reason: 'Model returned a chapter timestamp not present in the source transcript.',
        };
      }
      chapters.push({ timestamp: formatCanonicalTimestamp(c.timestamp), title, description });
    }
  }

  if (chapters.length < 2) {
    return { ok: false, reason: 'Not enough valid chapters were returned.' };
  }

  return {
    ok: true,
    data: {
      centralSubject,
      keyPoints,
      short,
      detailed,
      takeaways,
      chapters,
    },
  };
}

/**
 * Shared Web Standard Request -> Response handler for both Netlify Functions
 * (production) and the local Vite dev middleware.
 */
export async function handleSummarizeTranscriptRequest(
  request: Request,
  config: SummarizeConfig
): Promise<Response> {
  if (request.method !== 'POST') {
    return errorResponse('METHOD_NOT_ALLOWED', 'Only POST requests are allowed.', 405);
  }

  const readResult = await readRequestTextWithByteLimit(request, MAX_SUMMARIZE_BODY_BYTES);
  if (!readResult.ok) {
    if (readResult.reason === 'too_large') {
      return errorResponse(
        'PAYLOAD_TOO_LARGE',
        `Request exceeds maximum supported size. Please keep transcripts under ${MAX_TRANSCRIPT_CHARS.toLocaleString()} characters.`,
        413
      );
    }
    return errorResponse('INVALID_INPUT', 'Unable to read request body.', 400);
  }

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(readResult.text);
  } catch {
    return errorResponse('INVALID_INPUT', 'Request body must be valid JSON.', 400);
  }

  if (!rawJson || typeof rawJson !== 'object' || Array.isArray(rawJson)) {
    return errorResponse('INVALID_INPUT', 'Invalid request body.', 400);
  }

  const body = rawJson as Record<string, unknown>;
  const transcript = typeof body.transcript === 'string' ? body.transcript.replace(/\r\n/g, '\n').trim() : '';
  const regenerate = body.regenerate === true;

  if (transcript.length < MIN_TRANSCRIPT_CHARS) {
    return errorResponse(
      'INVALID_INPUT',
      `Please paste a transcript of at least ${MIN_TRANSCRIPT_CHARS} characters before summarizing.`,
      400
    );
  }

  if (transcript.length > MAX_TRANSCRIPT_CHARS) {
    return errorResponse(
      'TRANSCRIPT_TOO_LONG',
      `This transcript is ${transcript.length.toLocaleString()} characters, which exceeds the ${MAX_TRANSCRIPT_CHARS.toLocaleString()}-character limit. Please split it into smaller sections—VidForge does not silently truncate your transcript.`,
      413
    );
  }

  const allowedTimestamps = extractTranscriptTimestamps(transcript);
  const hasTimestamps = allowedTimestamps.size > 0;
  const chunks = chunkTranscript(transcript, CHUNK_TARGET_CHARS);

  if (chunks.length > MAX_CHUNKS) {
    return errorResponse(
      'TRANSCRIPT_TOO_LONG',
      `This transcript requires ${chunks.length} sections, which exceeds the maximum of ${MAX_CHUNKS} sections per request. Please split it into smaller parts.`,
      413
    );
  }

  const hasAnyAiKey = Boolean(
    (config.geminiApiKey && config.geminiApiKey.trim()) ||
      (config.groqApiKey && config.groqApiKey.trim()) ||
      config._testOverrides?.callGemini ||
      config._testOverrides?.callGroq
  );
  if (!hasAnyAiKey) {
    return errorResponse(
      'MISSING_CONFIG',
      'The summarization service is temporarily unavailable on the server.',
      503
    );
  }

  if (request.signal?.aborted) {
    return errorResponse('REQUEST_CANCELLED', 'Request was cancelled.', 499);
  }

  const wantsNdjson = (request.headers.get('accept') || '')
    .toLowerCase()
    .includes('application/x-ndjson');

  const rawMaxTotalMs = resolveSummarizeMaxTotalMs(config.env, config.maxTotalMs);
  // Buffered JSON responses must finish within Netlify's 20s initial response-header deadline;
  // NDJSON streaming responses flush headers immediately and use the full configured budget.
  const maxTotalMs = wantsNdjson
    ? rawMaxTotalMs
    : Math.min(rawMaxTotalMs, BUFFERED_ROUTE_MAX_TOTAL_MS);
  const maxModelCalls = resolveSummarizeMaxModelCalls(config.env, config.maxModelCalls);

  const requestController = new AbortController();
  let clientCancelled = false;
  let timedOut = false;

  const onClientAbort = () => {
    clientCancelled = true;
    requestController.abort(new DOMException('Client disconnected', 'AbortError'));
  };

  request.signal?.addEventListener('abort', onClientAbort, { once: true });

  const deadlineTimer = setTimeout(() => {
    timedOut = true;
    requestController.abort(new DOMException('Summarization deadline exceeded', 'TimeoutError'));
  }, maxTotalMs);

  let cleanedUp = false;
  const cleanupAll = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    clearTimeout(deadlineTimer);
    request.signal?.removeEventListener('abort', onClientAbort);
  };

  const sharedBudget = createAiExecutionBudget({
    maxTotalMs,
    maxModelCalls,
    maxFailoversPerStage: chunks.length > 1 ? 2 : 4,
    maxInvalidOutputRetries: chunks.length > 1 ? 4 : 2,
    signal: requestController.signal,
  });

  type RunOutcome =
    | { ok: true; payload: TranscriptSummaryResponse }
    | { ok: false; code: SummarizeErrorCode; message: string; status: number };

  const executeSummarization = async (
    emitStatus?: (phase: string, message: string, current?: number, total?: number) => void
  ): Promise<RunOutcome> => {
    // Single-pass path for normal transcripts
    if (chunks.length === 1) {
      emitStatus?.('synthesizing', 'Generating your summary...');
      const systemInstruction = buildFinalSystemInstruction(hasTimestamps, false);
      const userPrompt = [
        `Transcript length: ${transcript.length} characters`,
        `Contains timestamps: ${hasTimestamps ? 'Yes (use ONLY exact timestamps present below)' : 'No (set all chapter timestamps to null)'}`,
        regenerate
          ? `Regeneration requested (variation: ${Date.now()}-${Math.random().toString(36).slice(2, 6)}). Express the summary freshly while remaining 100% faithful to the transcript.`
          : '',
        wrapUntrustedInput('transcript', transcript),
      ]
        .filter(Boolean)
        .join('\n\n');

      const outcome = await executeWithAiFailover<TranscriptSummaryData>({
        label: 'summarize',
        task: 'transcript-summarization',
        geminiApiKey: config.geminiApiKey,
        groqApiKey: config.groqApiKey,
        routingPolicy: config.routingPolicy,
        systemInstruction,
        userPrompt,
        geminiSchema: FINAL_SUMMARY_SCHEMA,
        geminiMaxOutputTokens: 4096,
        groqMaxTokens: 3200,
        groqTemperature: regenerate ? 0.5 : 0.3,
        regenerate,
        timeoutMs: Math.min(DEFAULT_PROVIDER_TIMEOUT_MS, maxTotalMs),
        maxDiscoveryMs: Math.min(4_000, Math.max(500, Math.floor(maxTotalMs * 0.25))),
        budget: sharedBudget,
        validate: (raw) => validateFinalSummary(raw, allowedTimestamps, hasTimestamps),
        callGeminiOverride: config._testOverrides?.callGemini,
        callGroqOverride: config._testOverrides?.callGroq,
      });

      if (clientCancelled) {
        return { ok: false, code: 'REQUEST_CANCELLED', message: 'Request was cancelled.', status: 499 };
      }
      if (!outcome.ok) {
        if (timedOut || sharedBudget.abortedByDeadline) {
          return {
            ok: false,
            code: 'PROVIDER_TIMEOUT',
            message: 'Processing could not be completed within the available time. Please try again.',
            status: 504,
          };
        }
        return { ok: false, code: outcome.code, message: outcome.message, status: outcome.status };
      }

      return {
        ok: true,
        payload: {
          ...outcome.result.data,
          timestampsAvailable: hasTimestamps,
          chunked: false,
          chunksProcessed: 1,
        },
      };
    }

    // Long transcript path: ordered chunk digest -> final synthesis under ONE shared budget
    const chunkDigests: ChunkDigest[] = [];
    for (let i = 0; i < chunks.length; i++) {
      if (clientCancelled) {
        return { ok: false, code: 'REQUEST_CANCELLED', message: 'Request was cancelled.', status: 499 };
      }
      if (timedOut || sharedBudget.abortedByDeadline || sharedBudget.remainingModelCalls <= 0) {
        return {
          ok: false,
          code: 'PROVIDER_TIMEOUT',
          message:
            'Processing could not be completed within the available time. Please try splitting the transcript into smaller sections.',
          status: 504,
        };
      }

      emitStatus?.(
        'chunking',
        `Analyzing part ${i + 1} of ${chunks.length}...`,
        i + 1,
        chunks.length
      );

      const chunkText = chunks[i];
      const chunkAllowedTs = extractTranscriptTimestamps(chunkText);
      const chunkHasTs = chunkAllowedTs.size > 0;
      const chunkSystem = buildChunkSystemInstruction(chunkHasTs);
      const chunkUser = [
        `Chunk ${i + 1} of ${chunks.length} (preserve chronological order).`,
        `Contains timestamps: ${chunkHasTs ? 'Yes' : 'No (set timestamp to null)'}`,
        wrapUntrustedInput('transcript_chunk', chunkText),
      ].join('\n\n');

      const chunkOutcome = await executeWithAiFailover<ChunkDigest>({
        label: `summarize-chunk-${i + 1}`,
        task: 'transcript-summarization',
        geminiApiKey: config.geminiApiKey,
        groqApiKey: config.groqApiKey,
        routingPolicy: config.routingPolicy,
        systemInstruction: chunkSystem,
        userPrompt: chunkUser,
        geminiSchema: CHUNK_DIGEST_SCHEMA,
        geminiMaxOutputTokens: 2048,
        groqMaxTokens: 1600,
        groqTemperature: 0.2,
        regenerate: false,
        timeoutMs: Math.min(12_000, maxTotalMs),
        maxDiscoveryMs: Math.min(3_500, Math.max(500, Math.floor(maxTotalMs * 0.2))),
        budget: sharedBudget,
        validate: (raw) => validateChunkDigest(raw, chunkAllowedTs),
        callGeminiOverride: config._testOverrides?.callGemini,
        callGroqOverride: config._testOverrides?.callGroq,
      });

      if (clientCancelled) {
        return { ok: false, code: 'REQUEST_CANCELLED', message: 'Request was cancelled.', status: 499 };
      }
      if (!chunkOutcome.ok) {
        if (timedOut || sharedBudget.abortedByDeadline) {
          return {
            ok: false,
            code: 'PROVIDER_TIMEOUT',
            message:
              'Processing could not be completed within the available time. Please try splitting the transcript into smaller sections.',
            status: 504,
          };
        }
        return {
          ok: false,
          code: chunkOutcome.code,
          message: chunkOutcome.message,
          status: chunkOutcome.status,
        };
      }

      chunkDigests.push(chunkOutcome.result.data);
    }

    if (clientCancelled) {
      return { ok: false, code: 'REQUEST_CANCELLED', message: 'Request was cancelled.', status: 499 };
    }
    if (timedOut || sharedBudget.abortedByDeadline || sharedBudget.remainingModelCalls <= 0) {
      return {
        ok: false,
        code: 'PROVIDER_TIMEOUT',
        message:
          'Processing could not be completed within the available time. Please try splitting the transcript into smaller sections.',
        status: 504,
      };
    }

    emitStatus?.('synthesizing', 'Combining all parts into your summary...');

    const combinedDigests = chunkDigests
      .map((d, idx) => {
        const markerLines = d.markers
          .map((m) => `- ${m.timestamp ?? 'NO_TS'} | ${m.label}: ${m.summary}`)
          .join('\n');
        return [
          `=== PART ${idx + 1} OF ${chunkDigests.length}: ${d.sectionFocus} ===`,
          'Key facts & points:\n' + d.factsAndPoints.map((p) => `- ${p}`).join('\n'),
          d.takeaways.length > 0
            ? 'Takeaways:\n' + d.takeaways.map((t) => `- ${t}`).join('\n')
            : '',
          markerLines ? 'Section markers:\n' + markerLines : '',
        ]
          .filter(Boolean)
          .join('\n');
      })
      .join('\n\n');

    const synthSystem = buildFinalSystemInstruction(hasTimestamps, true);
    const synthUser = [
      `The original transcript was split into ${chunks.length} ordered parts (${transcript.length} total characters). Synthesize all parts into one coherent, non-repetitive final summary covering the entire transcript.`,
      `Contains timestamps: ${hasTimestamps ? 'Yes (use ONLY exact timestamps from the section markers below)' : 'No (set all chapter timestamps to null)'}`,
      regenerate
        ? `Regeneration requested (variation: ${Date.now()}-${Math.random().toString(36).slice(2, 6)}). Express the final summary freshly while keeping every fact faithful.`
        : '',
      wrapUntrustedInput('section_digests', combinedDigests),
    ]
      .filter(Boolean)
      .join('\n\n');

    const finalOutcome = await executeWithAiFailover<TranscriptSummaryData>({
      label: 'summarize-synth',
      task: 'transcript-summarization',
      geminiApiKey: config.geminiApiKey,
      groqApiKey: config.groqApiKey,
      routingPolicy: config.routingPolicy,
      systemInstruction: synthSystem,
      userPrompt: synthUser,
      geminiSchema: FINAL_SUMMARY_SCHEMA,
      geminiMaxOutputTokens: 4096,
      groqMaxTokens: 3200,
      groqTemperature: regenerate ? 0.5 : 0.3,
      regenerate,
      timeoutMs: Math.min(14_000, maxTotalMs),
      maxDiscoveryMs: Math.min(3_500, Math.max(500, Math.floor(maxTotalMs * 0.2))),
      budget: sharedBudget,
      validate: (raw) => validateFinalSummary(raw, allowedTimestamps, hasTimestamps),
      callGeminiOverride: config._testOverrides?.callGemini,
      callGroqOverride: config._testOverrides?.callGroq,
    });

    if (clientCancelled) {
      return { ok: false, code: 'REQUEST_CANCELLED', message: 'Request was cancelled.', status: 499 };
    }
    if (!finalOutcome.ok) {
      if (timedOut || sharedBudget.abortedByDeadline) {
        return {
          ok: false,
          code: 'PROVIDER_TIMEOUT',
          message:
            'Processing could not be completed within the available time. Please try splitting the transcript into smaller sections.',
          status: 504,
        };
      }
      return {
        ok: false,
        code: finalOutcome.code,
        message: finalOutcome.message,
        status: finalOutcome.status,
      };
    }

    return {
      ok: true,
      payload: {
        ...finalOutcome.result.data,
        timestampsAvailable: hasTimestamps,
        chunked: true,
        chunksProcessed: chunks.length,
      },
    };
  };

  if (wantsNdjson) {
    const encoder = new TextEncoder();
    let streamClosed = false;

    const emitEvent = (
      controller: ReadableStreamDefaultController<Uint8Array>,
      event: Record<string, unknown>
    ) => {
      if (streamClosed || clientCancelled) return;
      try {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      } catch {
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

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          emitEvent(controller, {
            type: 'status',
            phase: 'accepted',
            message: 'Processing your transcript...',
          });

          const outcome = await executeSummarization((phase, message, current, total) => {
            const payload: Record<string, unknown> = { type: 'status', phase, message };
            if (typeof current === 'number') payload.current = current;
            if (typeof total === 'number') payload.total = total;
            emitEvent(controller, payload);
          });

          if (clientCancelled || streamClosed) {
            closeStream(controller);
            return;
          }

          if (!outcome.ok) {
            emitEvent(controller, {
              type: 'error',
              code: outcome.code,
              message: outcome.message,
            });
            closeStream(controller);
            return;
          }

          emitEvent(controller, { type: 'result', data: outcome.payload });
          emitEvent(controller, { type: 'complete' });
          closeStream(controller);
        } catch {
          if (!clientCancelled && !streamClosed) {
            emitEvent(controller, {
              type: 'error',
              code: timedOut ? 'PROVIDER_TIMEOUT' : 'PROVIDER_ERROR',
              message: timedOut
                ? 'Processing could not be completed within the available time. Please try again.'
                : 'Unable to summarize this transcript right now. Please try again.',
            });
            closeStream(controller);
          }
        } finally {
          cleanupAll();
        }
      },
      cancel() {
        streamClosed = true;
        onClientAbort();
        cleanupAll();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        ...BASE_API_SECURITY_HEADERS,
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-store, no-transform',
      },
    });
  }

  // Backward-compatible buffered JSON mode (deadline capped below Netlify's 20s header limit)
  try {
    const outcome = await executeSummarization();
    if (!outcome.ok) {
      return errorResponse(outcome.code, outcome.message, outcome.status);
    }
    return jsonResponse(outcome.payload, 200);
  } finally {
    cleanupAll();
  }
}
