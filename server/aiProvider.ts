import { GoogleGenAI } from '@google/genai';
import {
  AiProviderId,
  AiTaskId,
  CandidateModel,
  DEFAULT_MAX_FALLBACK_ATTEMPTS,
  DEFAULT_MAX_TOTAL_REQUEST_MS,
  DiscoveredModel,
  discoverGeminiModels,
  discoverGroqModels,
  estimateTokenCount,
  modelHealthRegistry,
  ModelRoutingPolicy,
  selectCandidateModels,
} from './modelRegistry.ts';

export const GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const GROQ_MODEL = 'openai/gpt-oss-120b';
const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';

export const DEFAULT_PROVIDER_TIMEOUT_MS = 25_000;

export class ProviderError extends Error {
  readonly code:
    | 'RATE_LIMIT'
    | 'TIMEOUT'
    | 'UNAVAILABLE'
    | 'AUTH_ERROR'
    | 'BAD_REQUEST'
    | 'CONTEXT_LIMIT'
    | 'INVALID_OUTPUT'
    | 'MISSING_KEY';
  readonly fallbackEligible: boolean;
  /** True when the error applies to the entire provider (e.g. invalid API key), skipping its other models. */
  readonly skipProvider: boolean;

  constructor(
    code: ProviderError['code'],
    message: string,
    fallbackEligible: boolean,
    skipProvider = false
  ) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.fallbackEligible = fallbackEligible;
    this.skipProvider = skipProvider;
  }
}

export function classifyHttpOrSdkError(err: unknown): ProviderError {
  if (err instanceof ProviderError) return err;

  const baseMessage = err instanceof Error ? err.message : String(err ?? '');
  const rawBody =
    err && typeof err === 'object' && typeof (err as { body?: unknown }).body === 'string'
      ? (err as { body: string }).body
      : '';
  const combined = `${baseMessage}\n${rawBody}`;

  const statusMatch =
    (err as { status?: number; statusCode?: number })?.status ??
    (err as { statusCode?: number })?.statusCode ??
    (() => {
      const m = baseMessage.match(/^(?:HTTP\s+)?(400|401|403|404|408|413|429|500|502|503|504)\b/i);
      return m ? Number(m[1]) : undefined;
    })();

  const name = err instanceof Error ? err.name : '';
  if (name === 'TimeoutError' || name === 'AbortError' || /timed?\s*out/i.test(combined)) {
    return new ProviderError('TIMEOUT', 'The AI provider timed out.', true, false);
  }

  if (statusMatch === 429 || /RESOURCE_EXHAUSTED|rate[_\s]?limit|quota/i.test(combined)) {
    return new ProviderError('RATE_LIMIT', 'AI provider rate limit or quota reached.', true, false);
  }

  const isKeyOrAuthError =
    statusMatch === 401 ||
    statusMatch === 403 ||
    /API_KEY_INVALID|API key not valid|invalid api key|PERMISSION_DENIED|invalid_api_key/i.test(
      combined
    );

  if (isKeyOrAuthError) {
    return new ProviderError(
      'AUTH_ERROR',
      'AI provider authentication failed or the configured API key is invalid.',
      true,
      true
    );
  }

  if (
    statusMatch === 413 ||
    /context[_\s]?length|too many tokens|maximum context|token limit/i.test(combined)
  ) {
    return new ProviderError(
      'CONTEXT_LIMIT',
      'Input exceeded the selected model context limit.',
      true,
      false
    );
  }

  if (
    statusMatch === 404 ||
    /NOT_FOUND|model.*not.*found|decommissioned|unavailable|no longer available/i.test(combined)
  ) {
    return new ProviderError(
      'UNAVAILABLE',
      'Requested AI model is temporarily unavailable.',
      true,
      false
    );
  }

  if (statusMatch === 408 || (statusMatch !== undefined && statusMatch >= 500)) {
    return new ProviderError(
      'UNAVAILABLE',
      'AI provider experienced a temporary service error.',
      true,
      false
    );
  }

  if (
    statusMatch === 400 &&
    /response_format|json_object|structured|thinking[_\s]?level|reasoning_effort|unsupported/i.test(
      combined
    )
  ) {
    return new ProviderError(
      'UNAVAILABLE',
      'Selected model does not support the requested format or option.',
      true,
      false
    );
  }

  if (statusMatch === 400) {
    return new ProviderError(
      'BAD_REQUEST',
      'AI request was rejected due to an invalid request.',
      false,
      false
    );
  }

  return new ProviderError('UNAVAILABLE', 'Unable to reach the AI provider.', true, false);
}

export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  controller?: AbortController
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller?.abort();
          reject(new ProviderError('TIMEOUT', 'The AI provider request timed out.', true, false));
        }, ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function stripJsonFences(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export async function invokeGeminiJson(options: {
  model?: string;
  systemInstruction: string;
  userPrompt: string;
  schema: Record<string, unknown>;
  apiKey: string;
  maxOutputTokens?: number;
  regenerate?: boolean;
  supportsThinkingMinimal?: boolean;
  timeoutMs?: number;
}): Promise<string> {
  const modelId = options.model || GEMINI_MODEL;
  const timeoutMs = options.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS;
  const ai = new GoogleGenAI({
    apiKey: options.apiKey.trim(),
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: timeoutMs,
    },
  });

  const generationConfig: {
    thinking_level?: 'minimal';
    max_output_tokens: number;
    seed?: number;
  } = {
    max_output_tokens: options.maxOutputTokens ?? 4096,
  };

  if (options.supportsThinkingMinimal !== false) {
    generationConfig.thinking_level = 'minimal';
  }

  if (options.regenerate) {
    generationConfig.seed = Math.floor(Math.random() * 2_000_000_000) + 1;
  }

  const interaction = await withTimeout(
    ai.interactions.create(
      {
        model: modelId,
        input: options.userPrompt,
        system_instruction: options.systemInstruction,
        generation_config: generationConfig,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: options.schema,
        },
        store: false,
      },
      { maxRetries: 0 }
    ),
    timeoutMs
  );

  const text = interaction.output_text;
  if (!text || !text.trim()) {
    throw new ProviderError('INVALID_OUTPUT', 'Gemini returned an empty response.', true, false);
  }
  return text;
}

export async function invokeGroqJson(options: {
  model?: string;
  systemInstruction: string;
  userPrompt: string;
  apiKey: string;
  maxTokens?: number;
  temperature?: number;
  supportsReasoningEffort?: boolean;
  timeoutMs?: number;
}): Promise<string> {
  const modelId = options.model || GROQ_MODEL;
  const timeoutMs = options.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS;
  const controller = new AbortController();

  const payload: Record<string, unknown> = {
    model: modelId,
    messages: [
      { role: 'system', content: options.systemInstruction },
      { role: 'user', content: options.userPrompt },
    ],
    response_format: { type: 'json_object' },
    max_tokens: options.maxTokens ?? 3200,
    temperature: options.temperature ?? 0.4,
  };

  if (options.supportsReasoningEffort ?? /gpt-oss/i.test(modelId)) {
    payload.reasoning_effort = 'low';
  }

  let res: Response;
  try {
    res = await withTimeout(
      fetch(GROQ_CHAT_COMPLETIONS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${options.apiKey.trim()}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      }),
      timeoutMs,
      controller
    );
  } catch (err) {
    throw classifyHttpOrSdkError(err);
  }

  if (!res.ok) {
    let reason = '';
    try {
      const errJson = (await res.json()) as { error?: { message?: string; code?: string } };
      reason = errJson?.error?.code || errJson?.error?.message || '';
    } catch {
      reason = '';
    }
    const err = new Error(`${res.status} ${reason}`);
    (err as { status?: number }).status = res.status;
    throw classifyHttpOrSdkError(err);
  }

  let data: {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  try {
    data = (await res.json()) as typeof data;
  } catch {
    throw new ProviderError('INVALID_OUTPUT', 'Groq returned malformed JSON envelope.', true, false);
  }

  const content = data?.choices?.[0]?.message?.content;
  if (!content || !content.trim()) {
    throw new ProviderError('INVALID_OUTPUT', 'Groq returned an empty response.', true, false);
  }
  return content;
}

export interface FailoverResult<T> {
  data: T;
  provider: AiProviderId;
  model: string;
  fallbackUsed: boolean;
  attemptsCount?: number;
}

export interface FailoverError {
  ok: false;
  status: number;
  code:
    | 'MISSING_CONFIG'
    | 'PROVIDER_RATE_LIMIT'
    | 'PROVIDER_TIMEOUT'
    | 'PROVIDER_ERROR'
    | 'INVALID_MODEL_OUTPUT';
  message: string;
}

function buildOverrideCandidates(
  geminiKey: string,
  groqKey: string,
  geminiModels?: string[],
  groqModels?: string[]
): CandidateModel[] {
  const candidates: CandidateModel[] = [];
  if (geminiKey) {
    const ids = geminiModels && geminiModels.length > 0 ? geminiModels : [GEMINI_MODEL];
    for (const id of ids) {
      candidates.push({
        provider: 'gemini',
        id,
        displayName: id,
        score: 100,
        costTier: 'free-verified',
        contextWindow: 1_048_576,
        supportsStructuredJson: true,
        supportsThinkingMinimal: true,
        supportsReasoningEffort: false,
        inCooldown: false,
        avgLatencyMs: null,
      });
    }
  }
  if (groqKey) {
    const ids = groqModels && groqModels.length > 0 ? groqModels : [GROQ_MODEL];
    for (const id of ids) {
      candidates.push({
        provider: 'groq',
        id,
        displayName: id,
        score: 60,
        costTier: 'free-verified',
        contextWindow: 131_072,
        supportsStructuredJson: true,
        supportsThinkingMinimal: false,
        supportsReasoningEffort: /gpt-oss/i.test(id),
        inCooldown: false,
        avgLatencyMs: null,
      });
    }
  }
  return candidates;
}

/**
 * Shared task-aware multi-model failover executor.
 * Discovers/caches approved compatible models per configured provider, ranks them
 * for the task (lightweight/Flash-Lite first, healthy latency & free tier preferred),
 * enforces bounded failover attempts and total request duration, and short-circuits
 * a provider immediately on authentication errors.
 */
export async function executeWithAiFailover<T>(options: {
  label: string;
  task?: AiTaskId;
  geminiApiKey?: string;
  groqApiKey?: string;
  systemInstruction: string;
  userPrompt: string;
  geminiSchema: Record<string, unknown>;
  geminiMaxOutputTokens?: number;
  groqMaxTokens?: number;
  groqTemperature?: number;
  regenerate?: boolean;
  timeoutMs?: number;
  maxAttempts?: number;
  maxTotalDurationMs?: number;
  estimatedInputTokens?: number;
  routingPolicy?: ModelRoutingPolicy;
  validate: (rawText: string) => { ok: true; data: T } | { ok: false; reason: string };
  callGeminiOverride?: (systemInstruction: string, userPrompt: string, apiKey: string) => Promise<string>;
  callGroqOverride?: (systemInstruction: string, userPrompt: string, apiKey: string) => Promise<string>;
  /** Optional multi-model override hook for deterministic failover unit tests. */
  callModelOverride?: (
    provider: AiProviderId,
    model: string,
    systemInstruction: string,
    userPrompt: string,
    apiKey: string
  ) => Promise<string>;
  /** Optional explicit candidate list override for deterministic unit tests. */
  discoveredModelsOverride?: DiscoveredModel[];
}): Promise<{ ok: true; result: FailoverResult<T> } | FailoverError> {
  const geminiKey = options.geminiApiKey?.trim() || '';
  const groqKey = options.groqApiKey?.trim() || '';

  if (!geminiKey && !groqKey) {
    return {
      ok: false,
      status: 503,
      code: 'MISSING_CONFIG',
      message:
        'AI generation is not configured on the server. Add GEMINI_API_KEY (and optional GROQ_API_KEY fallback) in the environment.',
    };
  }

  const task: AiTaskId = options.task ?? 'title-description';
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_FALLBACK_ATTEMPTS;
  const maxTotalMs = options.maxTotalDurationMs ?? DEFAULT_MAX_TOTAL_REQUEST_MS;
  const perAttemptCapMs = options.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS;
  const startedAt = Date.now();
  const policy = options.routingPolicy ?? {};
  const estimatedInputTokens =
    options.estimatedInputTokens ??
    estimateTokenCount(`${options.systemInstruction}\n${options.userPrompt}`);

  let candidates: CandidateModel[] = [];

  if (options.callGeminiOverride || options.callGroqOverride) {
    // Keep legacy Stage 3B/3C/3D unit-test overrides deterministic without hitting discovery
    candidates = buildOverrideCandidates(
      geminiKey && options.callGeminiOverride ? geminiKey : '',
      groqKey && options.callGroqOverride ? groqKey : ''
    );
  } else if (options.discoveredModelsOverride) {
    const filtered = options.discoveredModelsOverride.filter((m) =>
      m.provider === 'gemini' ? Boolean(geminiKey) : Boolean(groqKey)
    );
    candidates = selectCandidateModels({
      task,
      discoveredModels: filtered,
      estimatedInputTokens,
      maxCandidates: maxAttempts,
    });
  } else {
    const discovered: DiscoveredModel[] = [];
    const discoveryTasks: Promise<void>[] = [];

    if (geminiKey) {
      discoveryTasks.push(
        discoverGeminiModels(geminiKey, policy).then((entry) => {
          discovered.push(...entry.models);
        })
      );
    }
    if (groqKey) {
      discoveryTasks.push(
        discoverGroqModels(groqKey, policy).then((entry) => {
          discovered.push(...entry.models);
        })
      );
    }

    await Promise.all(discoveryTasks);

    candidates = selectCandidateModels({
      task,
      discoveredModels: discovered,
      estimatedInputTokens,
      maxCandidates: maxAttempts,
    });
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      status: 503,
      code: 'PROVIDER_ERROR',
      message:
        'No approved compatible AI models are currently available for this request under the server cost-control policy.',
    };
  }

  const skippedProviders = new Set<AiProviderId>();
  const failures: ProviderError[] = [];
  let attempts = 0;

  for (let i = 0; i < candidates.length; i++) {
    if (attempts >= maxAttempts) break;
    const candidate = candidates[i];
    if (skippedProviders.has(candidate.provider)) continue;

    const elapsedMs = Date.now() - startedAt;
    const remainingBudgetMs = maxTotalMs - elapsedMs;
    if (remainingBudgetMs <= 500) {
      failures.push(new ProviderError('TIMEOUT', 'Total request duration budget exceeded.', false));
      break;
    }

    const attemptTimeoutMs = Math.min(perAttemptCapMs, remainingBudgetMs);
    const apiKey = candidate.provider === 'gemini' ? geminiKey : groqKey;
    const attemptStart = Date.now();
    attempts += 1;

    try {
      let rawOutput: string;
      if (options.callModelOverride) {
        rawOutput = await options.callModelOverride(
          candidate.provider,
          candidate.id,
          options.systemInstruction,
          options.userPrompt,
          apiKey
        );
      } else if (candidate.provider === 'gemini' && options.callGeminiOverride) {
        rawOutput = await options.callGeminiOverride(
          options.systemInstruction,
          options.userPrompt,
          apiKey
        );
      } else if (candidate.provider === 'groq' && options.callGroqOverride) {
        rawOutput = await options.callGroqOverride(
          options.systemInstruction,
          options.userPrompt,
          apiKey
        );
      } else if (candidate.provider === 'gemini') {
        rawOutput = await invokeGeminiJson({
          model: candidate.id,
          systemInstruction: options.systemInstruction,
          userPrompt: options.userPrompt,
          schema: options.geminiSchema,
          apiKey,
          maxOutputTokens: options.geminiMaxOutputTokens,
          regenerate: options.regenerate,
          supportsThinkingMinimal: candidate.supportsThinkingMinimal,
          timeoutMs: attemptTimeoutMs,
        });
      } else {
        rawOutput = await invokeGroqJson({
          model: candidate.id,
          systemInstruction: options.systemInstruction,
          userPrompt: options.userPrompt,
          apiKey,
          maxTokens: options.groqMaxTokens,
          temperature: options.groqTemperature,
          supportsReasoningEffort: candidate.supportsReasoningEffort,
          timeoutMs: attemptTimeoutMs,
        });
      }

      const checked = options.validate(rawOutput);
      const latencyMs = Date.now() - attemptStart;
      if (checked.ok) {
        modelHealthRegistry.recordSuccess(candidate.provider, candidate.id, latencyMs);
        return {
          ok: true,
          result: {
            data: checked.data,
            provider: candidate.provider,
            model: candidate.id,
            fallbackUsed: attempts > 1 || candidate.provider === 'groq',
            attemptsCount: attempts,
          },
        };
      }

      console.warn(`[${options.label}] ${candidate.provider}:${candidate.id} validation failed:`, checked.reason);
      modelHealthRegistry.recordFailure(candidate.provider, candidate.id, 'INVALID_OUTPUT');
      failures.push(new ProviderError('INVALID_OUTPUT', checked.reason, true, false));
    } catch (err) {
      const classified = classifyHttpOrSdkError(err);
      modelHealthRegistry.recordFailure(candidate.provider, candidate.id, classified.code);
      failures.push(classified);

      if (!classified.fallbackEligible) {
        return {
          ok: false,
          status: 400,
          code: 'PROVIDER_ERROR',
          message: 'The AI request could not be processed. Please adjust your input and try again.',
        };
      }

      if (classified.skipProvider) {
        // Authentication/key error applies to all models on this provider — skip immediately
        skippedProviders.add(candidate.provider);
      }
    }
  }

  // Classify final user-facing error safely without leaking raw upstream details
  if (failures.length > 0 && failures.every((f) => f.code === 'AUTH_ERROR')) {
    return {
      ok: false,
      status: 503,
      code: 'MISSING_CONFIG',
      message:
        'AI provider authentication failed. Verify the configured server API keys and try again.',
    };
  }

  if (failures.length > 0 && failures.every((f) => f.code === 'RATE_LIMIT')) {
    return {
      ok: false,
      status: 429,
      code: 'PROVIDER_RATE_LIMIT',
      message:
        'Available free-tier AI rate limits are temporarily reached. Please wait a minute and try again.',
    };
  }

  const last = failures[failures.length - 1];
  if (last?.code === 'TIMEOUT') {
    return {
      ok: false,
      status: 504,
      code: 'PROVIDER_TIMEOUT',
      message: 'The AI request timed out across available models. Please try again.',
    };
  }

  if (last?.code === 'INVALID_OUTPUT') {
    return {
      ok: false,
      status: 502,
      code: 'INVALID_MODEL_OUTPUT',
      message: 'Available AI models returned incomplete or invalid results. Please try again.',
    };
  }

  return {
    ok: false,
    status: 502,
    code: 'PROVIDER_ERROR',
    message:
      'Unable to complete the request right now because approved AI models are temporarily unavailable. Please try again shortly.',
  };
}
