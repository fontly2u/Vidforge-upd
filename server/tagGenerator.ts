import {
  DEFAULT_PROVIDER_TIMEOUT_MS,
  executeWithAiFailover,
  GEMINI_MODEL,
  GROQ_MODEL,
  stripJsonFences,
} from './aiProvider.ts';
import type { ModelRoutingPolicy } from './modelRegistry.ts';

export { GEMINI_MODEL, GROQ_MODEL };

export const MIN_TAG_TOPIC_CHARS = 3;
export const MAX_TAG_TOPIC_CHARS = 240;
export const MAX_TAG_TITLE_CHARS = 180;
export const MAX_TAGS_BODY_BYTES = 4_096;
export const YOUTUBE_TAG_CHAR_BUDGET = 500;

export interface GenerateTagsInput {
  topic: string;
  title: string;
  regenerate: boolean;
  avoidTags: string[];
}

export interface TagCategories {
  primary: string[];
  supporting: string[];
  longTail: string[];
}

export interface GenerateTagsData {
  tags: string[];
  categories: TagCategories;
  strategy: string;
  totalChars: number;
}

export interface GenerateTagsResponse extends GenerateTagsData {
  provider: 'gemini' | 'groq';
  model: string;
  fallbackUsed: boolean;
}

export type GenerateTagsErrorCode =
  | 'METHOD_NOT_ALLOWED'
  | 'INVALID_INPUT'
  | 'PAYLOAD_TOO_LARGE'
  | 'MISSING_CONFIG'
  | 'PROVIDER_RATE_LIMIT'
  | 'PROVIDER_TIMEOUT'
  | 'PROVIDER_ERROR'
  | 'INVALID_MODEL_OUTPUT';

export interface GenerateTagsErrorBody {
  error: {
    code: GenerateTagsErrorCode;
    message: string;
  };
}

export interface GenerateTagsConfig {
  geminiApiKey?: string;
  groqApiKey?: string;
  routingPolicy?: ModelRoutingPolicy;
  /** Optional dependency injection hooks used strictly for automated unit tests. */
  _testOverrides?: {
    callGemini?: (systemInstruction: string, userPrompt: string, apiKey: string) => Promise<string>;
    callGroq?: (systemInstruction: string, userPrompt: string, apiKey: string) => Promise<string>;
  };
}

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function jsonResponse(body: GenerateTagsResponse | GenerateTagsErrorBody, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function errorResponse(code: GenerateTagsErrorCode, message: string, status: number): Response {
  return jsonResponse({ error: { code, message } }, status);
}

const TAGS_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    strategy: {
      type: 'string',
      description:
        'Brief 1 to 2 sentence explanation of how these tags cover the topic, synonyms, and viewer search intent. Never claim guaranteed views, rankings, or virality.',
    },
    primaryTags: {
      type: 'array',
      items: { type: 'string' },
      description: '4 to 6 core, high-relevance YouTube tags describing the exact subject.',
    },
    supportingTags: {
      type: 'array',
      items: { type: 'string' },
      description: '4 to 6 closely related concepts, terminology, tools, or synonyms.',
    },
    longTailTags: {
      type: 'array',
      items: { type: 'string' },
      description: '4 to 6 natural multi-word search phrases viewers would type to find this video.',
    },
  },
  required: ['strategy', 'primaryTags', 'supportingTags', 'longTailTags'],
};

const BANNED_GENERIC_TAGS = new Set([
  'viral',
  'viral video',
  'viral videos',
  'trending',
  'trending now',
  'fyp',
  'for you',
  'foryou',
  'subscribe',
  'like and subscribe',
  'must watch',
  'best video',
  'youtube video',
  'youtube videos',
  'video',
  'videos',
  '2026 viral',
]);

function collapseText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n/g, ' ').replace(/\s+/g, ' ').trim();
}

export function validateGenerateTagsInput(
  raw: unknown
): { ok: true; data: GenerateTagsInput } | { ok: false; message: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, message: 'Invalid JSON body. Please submit a topic object.' };
  }

  const obj = raw as Record<string, unknown>;
  const topic = collapseText(obj.topic, MAX_TAG_TOPIC_CHARS + 1);
  const title = collapseText(obj.title, MAX_TAG_TITLE_CHARS + 1);
  const regenerate = obj.regenerate === true;

  if (topic.length < MIN_TAG_TOPIC_CHARS) {
    return {
      ok: false,
      message: `Please enter a video topic of at least ${MIN_TAG_TOPIC_CHARS} characters.`,
    };
  }

  if (topic.length > MAX_TAG_TOPIC_CHARS) {
    return {
      ok: false,
      message: `Video topic must be ${MAX_TAG_TOPIC_CHARS} characters or fewer.`,
    };
  }

  if (title.length > MAX_TAG_TITLE_CHARS) {
    return {
      ok: false,
      message: `Working title must be ${MAX_TAG_TITLE_CHARS} characters or fewer.`,
    };
  }

  const avoidTags: string[] = [];
  if (Array.isArray(obj.avoidTags)) {
    for (const item of obj.avoidTags.slice(0, 30)) {
      if (typeof item === 'string') {
        const cleaned = item.trim().slice(0, 80);
        if (cleaned) avoidTags.push(cleaned);
      }
    }
  }

  return {
    ok: true,
    data: { topic, title, regenerate, avoidTags },
  };
}

function buildSystemInstruction(): string {
  return [
    'You are an expert YouTube search and metadata strategist.',
    'Generate genuinely relevant, specific YouTube tags based on deep understanding of the video topic and working title—never just split words into repetitive templates.',
    '',
    'RULES:',
    '1. Understand the real subject, audience, domain terminology, synonyms, closely related concepts, and natural search queries viewers actually type.',
    '2. Every tag MUST be directly relevant to the submitted topic. Never add unrelated popular/trending tags such as "viral", "trending", "fyp", "subscribe", "must watch", "youtube video", or unrelated niches.',
    '3. Use clean, natural lowercase phrases without a leading "#" symbol, quotes, or punctuation clutter.',
    '4. Do NOT repeat the same tag or near-duplicate phrasing across categories.',
    '5. Keep tags concise (2 to 50 characters each) and aim for 12 to 18 total tags fitting comfortably inside YouTube Studio\'s 500-character tag budget.',
    '6. In `strategy`, briefly explain in 1 to 2 sentences how the primary, supporting, and long-tail tags work together for this specific video. Never claim guaranteed rankings, views, or virality.',
    '',
    'Return ONLY a single valid JSON object matching this exact camelCase shape (no markdown fences, no commentary):',
    '{',
    '  "strategy": "string",',
    '  "primaryTags": ["tag one", "tag two", "tag three", "tag four"],',
    '  "supportingTags": ["tag five", "tag six", "tag seven", "tag eight"],',
    '  "longTailTags": ["search phrase one", "search phrase two", "search phrase three", "search phrase four"]',
    '}',
  ].join('\n');
}

function buildUserPrompt(input: GenerateTagsInput): string {
  const parts = [
    `Video topic / main focus: ${input.topic}`,
    input.title ? `Optional working title: ${input.title}` : 'Optional working title: (none provided)',
  ];

  if (input.regenerate) {
    parts.push(
      `Regeneration requested (variation: ${Date.now()}-${Math.random().toString(36).slice(2, 7)}). Generate fresh, genuinely relevant alternative angles, synonyms, and search phrases.`
    );
  }

  if (input.avoidTags.length > 0) {
    parts.push(
      `Try to replace or diversify beyond these previously suggested tags where natural synonyms exist: ${input.avoidTags.join(', ')}`
    );
  }

  parts.push(
    'Return 4–6 primaryTags, 4–6 supportingTags, 4–6 longTailTags (no duplicates across groups), plus a brief `strategy` explanation.'
  );

  return parts.join('\n\n');
}

function cleanTag(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .replace(/^#+/, '')
    .replace(/["'`]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[.,;]+$/, '')
    .trim()
    .toLowerCase();
}

function computeYouTubeTagChars(tags: string[]): number {
  if (tags.length === 0) return 0;
  // YouTube counts comma separators plus quotes for multi-word tags loosely; plain joined length is standard UI reference
  return tags.join(', ').length;
}

export function validateGeneratedTagsOutput(
  rawText: string
): { ok: true; data: GenerateTagsData } | { ok: false; reason: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonFences(rawText));
  } catch {
    return { ok: false, reason: 'Tag output was not valid JSON.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: 'Tag output root must be a JSON object.' };
  }

  const root = parsed as Record<string, unknown>;
  const strategy = typeof root.strategy === 'string' ? root.strategy.replace(/\s+/g, ' ').trim().slice(0, 400) : '';
  if (!strategy || strategy.length < 15) {
    return { ok: false, reason: 'Tag strategy explanation is missing or too brief.' };
  }

  // Guard against guaranteeing rankings/views/virality
  if (/\bguarantee(?:d|s)?\s+(?:ranking|views|viral|virality|top\s*#?1)/i.test(strategy)) {
    return { ok: false, reason: 'Tag strategy made an unsupported ranking/view guarantee.' };
  }

  const seen = new Set<string>();
  const combined: string[] = [];
  let runningChars = 0;

  const ingest = (rawArr: unknown, maxItems: number): string[] => {
    if (!Array.isArray(rawArr)) return [];
    const group: string[] = [];
    for (const item of rawArr) {
      if (group.length >= maxItems) break;
      const tag = cleanTag(item);
      if (!tag || tag.length < 2 || tag.length > 60) continue;
      if (BANNED_GENERIC_TAGS.has(tag)) continue;
      if (seen.has(tag)) continue;
      const addedLen = combined.length === 0 ? tag.length : tag.length + 2;
      if (runningChars + addedLen > YOUTUBE_TAG_CHAR_BUDGET) continue;
      seen.add(tag);
      combined.push(tag);
      group.push(tag);
      runningChars += addedLen;
    }
    return group;
  };

  const primary = ingest(root.primaryTags, 6);
  const supporting = ingest(root.supportingTags, 6);
  const longTail = ingest(root.longTailTags, 6);

  if (combined.length < 6) {
    return { ok: false, reason: `Expected at least 6 distinct valid tags, received ${combined.length}.` };
  }

  return {
    ok: true,
    data: {
      tags: combined,
      categories: { primary, supporting, longTail },
      strategy,
      totalChars: computeYouTubeTagChars(combined),
    },
  };
}

/**
 * Shared Web Standard Request -> Response handler for both Netlify Functions
 * (production) and the local Vite dev server middleware.
 */
export async function handleGenerateTagsRequest(
  request: Request,
  config: GenerateTagsConfig
): Promise<Response> {
  if (request.method !== 'POST') {
    return errorResponse('METHOD_NOT_ALLOWED', 'Only POST requests are allowed.', 405);
  }

  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_TAGS_BODY_BYTES) {
      return errorResponse('PAYLOAD_TOO_LARGE', 'Request body is too large.', 413);
    }
  }

  let rawBodyText: string;
  try {
    rawBodyText = await request.text();
  } catch {
    return errorResponse('INVALID_INPUT', 'Unable to read request body.', 400);
  }

  if (rawBodyText.length > MAX_TAGS_BODY_BYTES) {
    return errorResponse('PAYLOAD_TOO_LARGE', 'Request body is too large.', 413);
  }

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(rawBodyText);
  } catch {
    return errorResponse('INVALID_INPUT', 'Request body must be valid JSON.', 400);
  }

  const validated = validateGenerateTagsInput(rawJson);
  if (!validated.ok) {
    return errorResponse('INVALID_INPUT', validated.message, 400);
  }

  const input = validated.data;
  const systemInstruction = buildSystemInstruction();
  const userPrompt = buildUserPrompt(input);

  const outcome = await executeWithAiFailover<GenerateTagsData>({
    label: 'generate-tags',
    task: 'tag-generation',
    geminiApiKey: config.geminiApiKey,
    groqApiKey: config.groqApiKey,
    routingPolicy: config.routingPolicy,
    systemInstruction,
    userPrompt,
    geminiSchema: TAGS_JSON_SCHEMA,
    geminiMaxOutputTokens: 1536,
    groqMaxTokens: 1400,
    groqTemperature: input.regenerate ? 0.8 : 0.55,
    regenerate: input.regenerate,
    timeoutMs: DEFAULT_PROVIDER_TIMEOUT_MS,
    validate: validateGeneratedTagsOutput,
    callGeminiOverride: config._testOverrides?.callGemini,
    callGroqOverride: config._testOverrides?.callGroq,
  });

  if (!outcome.ok) {
    return errorResponse(outcome.code, outcome.message, outcome.status);
  }

  return jsonResponse(
    {
      ...outcome.result.data,
      provider: outcome.result.provider,
      model: outcome.result.model,
      fallbackUsed: outcome.result.fallbackUsed,
    },
    200
  );
}
