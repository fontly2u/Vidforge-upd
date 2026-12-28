import { GoogleGenAI } from '@google/genai';

export type AiProviderId = 'gemini' | 'groq';
export type AiTaskId = 'title-description' | 'transcript-summarization' | 'tag-generation';

export interface DiscoveredModel {
  provider: AiProviderId;
  id: string;
  displayName: string;
  contextWindow: number | null;
  outputTokenLimit: number | null;
  supportedActions: string[];
  active: boolean;
  /** True only when model passes text generation compatibility checks (not image/audio/embedding/agent). */
  compatible: boolean;
  incompatibilityReason: string | null;
  /** True only when model is explicitly listed in the server-side approved cost policy. */
  approved: boolean;
  costTier: 'free-verified' | 'free-policy-approved' | 'paid-explicit' | 'unapproved';
  supportsStructuredJson: boolean;
  supportsThinkingMinimal: boolean;
  supportsReasoningEffort: boolean;
  discoveredAt: string;
}

export interface ModelPolicyEntry {
  provider: AiProviderId;
  id: string;
  displayName: string;
  tier: 'flash-lite' | 'flash' | 'lightweight' | 'balanced';
  costTier: 'free-verified' | 'free-policy-approved' | 'paid-explicit';
  defaultContextWindow: number;
  defaultOutputLimit: number;
  supportsStructuredJson: boolean;
  supportsThinkingMinimal?: boolean;
  supportsReasoningEffort?: boolean;
  /** Relative task suitability weights (0-30). */
  taskWeights: Record<AiTaskId, number>;
}

export interface ModelHealthRecord {
  provider: AiProviderId;
  model: string;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastErrorCode: string | null;
  consecutiveFailures: number;
  totalSuccesses: number;
  totalFailures: number;
  recentLatenciesMs: number[];
  avgLatencyMs: number | null;
  cooldownUntil: number;
  lastDiscoveryCheckAt: string | null;
}

export interface DiscoveryCacheEntry {
  provider: AiProviderId;
  models: DiscoveredModel[];
  fetchedAt: number;
  expiresAt: number;
  source: 'live' | 'fallback-baseline';
  lastError: string | null;
  authFailed: boolean;
}

export interface CandidateModel {
  provider: AiProviderId;
  id: string;
  displayName: string;
  score: number;
  costTier: DiscoveredModel['costTier'];
  contextWindow: number;
  supportsStructuredJson: boolean;
  supportsThinkingMinimal: boolean;
  supportsReasoningEffort: boolean;
  inCooldown: boolean;
  avgLatencyMs: number | null;
}

export interface ModelRoutingPolicy {
  allowPaidModels?: boolean;
  approvedGeminiModels?: string[];
  approvedGroqModels?: string[];
  discoveryTtlMs?: number;
}

export const GROQ_MODELS_URL = 'https://api.groq.com/openai/v1/models';
export const DEFAULT_DISCOVERY_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const DISCOVERY_TIMEOUT_MS = 6_000;
export const DEFAULT_MAX_FALLBACK_ATTEMPTS = 4;
export const DEFAULT_MAX_TOTAL_REQUEST_MS = 45_000;

const MIN_TASK_OUTPUT_TOKENS: Record<AiTaskId, number> = {
  'title-description': 3200,
  'transcript-summarization': 3200,
  'tag-generation': 1400,
};

/**
 * Explicitly verified/approved baseline models.
 * A model appearing in a provider's live `/models` list is NEVER assumed to be free
 * or eligible unless it appears here or is explicitly allowed via server env config.
 */
export const DEFAULT_APPROVED_MODELS: readonly ModelPolicyEntry[] = [
  // Gemini — empirically tested live with @google/genai Interactions API + JSON schema
  {
    provider: 'gemini',
    id: 'gemini-3.5-flash-lite',
    displayName: 'Gemini 3.5 Flash Lite',
    tier: 'flash-lite',
    costTier: 'free-verified',
    defaultContextWindow: 1_048_576,
    defaultOutputLimit: 65_536,
    supportsStructuredJson: true,
    supportsThinkingMinimal: true,
    taskWeights: {
      'title-description': 26,
      'transcript-summarization': 26,
      'tag-generation': 28,
    },
  },
  {
    provider: 'gemini',
    id: 'gemini-3.1-flash-lite',
    displayName: 'Gemini 3.1 Flash Lite',
    tier: 'flash-lite',
    costTier: 'free-verified',
    defaultContextWindow: 1_048_576,
    defaultOutputLimit: 65_536,
    supportsStructuredJson: true,
    supportsThinkingMinimal: true,
    taskWeights: {
      'title-description': 20,
      'transcript-summarization': 22,
      'tag-generation': 26,
    },
  },
  {
    provider: 'gemini',
    id: 'gemini-3.6-flash',
    displayName: 'Gemini 3.6 Flash',
    tier: 'flash',
    costTier: 'free-policy-approved',
    defaultContextWindow: 1_048_576,
    defaultOutputLimit: 65_536,
    supportsStructuredJson: true,
    supportsThinkingMinimal: true,
    taskWeights: {
      'title-description': 22,
      'transcript-summarization': 21,
      'tag-generation': 14,
    },
  },
  // Groq — openai/gpt-oss-120b verified live on Groq Free Plan in Stages 3B-3E
  {
    provider: 'groq',
    id: 'openai/gpt-oss-120b',
    displayName: 'GPT-OSS 120B (Groq)',
    tier: 'balanced',
    costTier: 'free-verified',
    defaultContextWindow: 131_072,
    defaultOutputLimit: 8_192,
    supportsStructuredJson: true,
    supportsReasoningEffort: true,
    taskWeights: {
      'title-description': 24,
      'transcript-summarization': 24,
      'tag-generation': 20,
    },
  },
  {
    provider: 'groq',
    id: 'openai/gpt-oss-20b',
    displayName: 'GPT-OSS 20B (Groq)',
    tier: 'lightweight',
    costTier: 'free-policy-approved',
    defaultContextWindow: 131_072,
    defaultOutputLimit: 8_192,
    supportsStructuredJson: true,
    supportsReasoningEffort: true,
    taskWeights: {
      'title-description': 18,
      'transcript-summarization': 18,
      'tag-generation': 24,
    },
  },
  {
    provider: 'groq',
    id: 'llama-3.1-8b-instant',
    displayName: 'Llama 3.1 8B Instant (Groq)',
    tier: 'lightweight',
    costTier: 'free-policy-approved',
    defaultContextWindow: 131_072,
    defaultOutputLimit: 8_192,
    supportsStructuredJson: true,
    supportsReasoningEffort: false,
    taskWeights: {
      'title-description': 14,
      'transcript-summarization': 14,
      'tag-generation': 22,
    },
  },
];

const POLICY_MAP = new Map<string, ModelPolicyEntry>(
  DEFAULT_APPROVED_MODELS.map((entry) => [`${entry.provider}:${entry.id}`, entry])
);

const INCOMPATIBLE_MODEL_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /(?:^|[-_/])(image|imagen|nano-banana)(?:$|[-_/])/i, reason: 'Image generation model' },
  { pattern: /(?:^|[-_/])(embedding|embed|bge)(?:$|[-_/])/i, reason: 'Embedding model' },
  { pattern: /(?:^|[-_/])(lyria|music|audio|tts|whisper|speech|transcribe)(?:$|[-_/])/i, reason: 'Audio/music/speech model' },
  { pattern: /(?:^|[-_/])(guard|moderation|safeguard|prompt-guard)(?:$|[-_/])/i, reason: 'Safety/guard model' },
  { pattern: /(?:^|[-_/])(antigravity|deep-research|omni)(?:$|[-_/])/i, reason: 'Agent/omni model not suited for JSON text tasks' },
  { pattern: /(?:^|[-_/])(veo|video|sora)(?:$|[-_/])/i, reason: 'Video generation model' },
  { pattern: /(?:^|[-_/])(gemma-3n|orpheus)(?:$|[-_/])/i, reason: 'Non-standard generation format' },
];

const PAID_OR_HEAVY_PATTERNS = [
  /gemini-\d+(?:\.\d+)?-pro\b/i,
  /gemini-4-(?:argon|carbon|hydrogen|neon|helium)/i,
  /gemini-helium/i,
];

function healthKey(provider: AiProviderId, model: string): string {
  return `${provider}:${model}`;
}

export function normalizeGeminiModelId(rawName: string): string {
  return rawName.trim().replace(/^models\//i, '');
}

export function parseEnvModelList(raw?: string): string[] {
  if (!raw || !raw.trim()) return [];
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((s) => normalizeGeminiModelId(s))
        .filter((s) => /^[A-Za-z0-9._:/-]{3,100}$/.test(s))
    )
  );
}

export function evaluateCompatibility(
  provider: AiProviderId,
  id: string,
  supportedActions: string[],
  active: boolean
): { compatible: boolean; reason: string | null } {
  if (!active) {
    return { compatible: false, reason: 'Model is marked inactive by provider' };
  }

  for (const rule of INCOMPATIBLE_MODEL_PATTERNS) {
    if (rule.pattern.test(id)) {
      return { compatible: false, reason: rule.reason };
    }
  }

  if (provider === 'gemini') {
    if (supportedActions.length > 0 && !supportedActions.includes('generateContent')) {
      return { compatible: false, reason: 'Does not support generateContent' };
    }
    // gemma models may not support strict JSON schema via Interactions API
    if (/^gemma-/i.test(id)) {
      return { compatible: false, reason: 'Gemma models are not approved for strict JSON schema routing' };
    }
  }

  return { compatible: true, reason: null };
}

function resolveApproval(
  provider: AiProviderId,
  id: string,
  policy: ModelRoutingPolicy
): {
  approved: boolean;
  costTier: DiscoveredModel['costTier'];
  entry?: ModelPolicyEntry;
} {
  const customList =
    provider === 'gemini' ? policy.approvedGeminiModels : policy.approvedGroqModels;
  const known = POLICY_MAP.get(healthKey(provider, id));

  if (customList && customList.length > 0) {
    const allowed = customList.includes(id);
    if (!allowed) return { approved: false, costTier: 'unapproved' };
    if (known) {
      return { approved: true, costTier: known.costTier, entry: known };
    }
    return {
      approved: true,
      costTier: policy.allowPaidModels ? 'paid-explicit' : 'free-policy-approved',
    };
  }

  if (known) {
    return { approved: true, costTier: known.costTier, entry: known };
  }

  // Never automatically promote unknown or heavy/paid models without explicit server opt-in
  if (policy.allowPaidModels === true && !PAID_OR_HEAVY_PATTERNS.some((p) => p.test(id))) {
    return { approved: true, costTier: 'paid-explicit' };
  }

  return { approved: false, costTier: 'unapproved' };
}

export class ModelHealthRegistry {
  private readonly records = new Map<string, ModelHealthRecord>();
  private lastSuccessfulRequest: { provider: AiProviderId; model: string; at: string } | null = null;

  private getOrCreate(provider: AiProviderId, model: string): ModelHealthRecord {
    const key = healthKey(provider, model);
    let existing = this.records.get(key);
    if (!existing) {
      existing = {
        provider,
        model,
        lastSuccessAt: null,
        lastFailureAt: null,
        lastErrorCode: null,
        consecutiveFailures: 0,
        totalSuccesses: 0,
        totalFailures: 0,
        recentLatenciesMs: [],
        avgLatencyMs: null,
        cooldownUntil: 0,
        lastDiscoveryCheckAt: null,
      };
      this.records.set(key, existing);
    }
    return existing;
  }

  recordDiscoveryCheck(provider: AiProviderId, model: string, atIso: string): void {
    const rec = this.getOrCreate(provider, model);
    rec.lastDiscoveryCheckAt = atIso;
  }

  recordSuccess(provider: AiProviderId, model: string, latencyMs: number, now = Date.now()): void {
    const rec = this.getOrCreate(provider, model);
    const iso = new Date(now).toISOString();
    rec.lastSuccessAt = iso;
    rec.consecutiveFailures = 0;
    rec.totalSuccesses += 1;
    rec.cooldownUntil = 0;
    rec.lastErrorCode = null;
    rec.recentLatenciesMs = [...rec.recentLatenciesMs.slice(-4), Math.max(1, Math.round(latencyMs))];
    rec.avgLatencyMs = Math.round(
      rec.recentLatenciesMs.reduce((a, b) => a + b, 0) / rec.recentLatenciesMs.length
    );
    this.lastSuccessfulRequest = { provider, model, at: iso };
  }

  recordFailure(
    provider: AiProviderId,
    model: string,
    errorCode: string,
    now = Date.now()
  ): void {
    const rec = this.getOrCreate(provider, model);
    rec.lastFailureAt = new Date(now).toISOString();
    rec.lastErrorCode = errorCode;
    rec.consecutiveFailures += 1;
    rec.totalFailures += 1;

    // Temporary cooldowns — never permanently blacklist a model
    if (errorCode === 'RATE_LIMIT') {
      rec.cooldownUntil = Math.max(rec.cooldownUntil, now + 60_000);
    } else if (errorCode === 'AUTH_ERROR') {
      rec.cooldownUntil = Math.max(rec.cooldownUntil, now + 5 * 60_000);
    } else if (rec.consecutiveFailures === 2) {
      rec.cooldownUntil = now + 60_000;
    } else if (rec.consecutiveFailures === 3) {
      rec.cooldownUntil = now + 180_000;
    } else if (rec.consecutiveFailures >= 4) {
      rec.cooldownUntil = now + 5 * 60_000;
    }
  }

  isInCooldown(provider: AiProviderId, model: string, now = Date.now()): boolean {
    const rec = this.records.get(healthKey(provider, model));
    return rec ? rec.cooldownUntil > now : false;
  }

  getRecord(provider: AiProviderId, model: string): ModelHealthRecord | undefined {
    const rec = this.records.get(healthKey(provider, model));
    return rec ? { ...rec, recentLatenciesMs: [...rec.recentLatenciesMs] } : undefined;
  }

  getSnapshot(): {
    records: ModelHealthRecord[];
    lastSuccessfulRequest: { provider: AiProviderId; model: string; at: string } | null;
  } {
    return {
      records: Array.from(this.records.values()).map((r) => ({
        ...r,
        recentLatenciesMs: [...r.recentLatenciesMs],
      })),
      lastSuccessfulRequest: this.lastSuccessfulRequest ? { ...this.lastSuccessfulRequest } : null,
    };
  }

  resetForTests(): void {
    this.records.clear();
    this.lastSuccessfulRequest = null;
  }
}

export const modelHealthRegistry = new ModelHealthRegistry();
const discoveryCache = new Map<AiProviderId, DiscoveryCacheEntry>();

export function clearDiscoveryCacheForTests(): void {
  discoveryCache.clear();
}

export function getDiscoveryCacheSnapshot(): DiscoveryCacheEntry[] {
  return Array.from(discoveryCache.values()).map((entry) => ({
    ...entry,
    models: entry.models.map((m) => ({ ...m, supportedActions: [...m.supportedActions] })),
  }));
}

function buildBaselineModels(
  provider: AiProviderId,
  policy: ModelRoutingPolicy,
  nowIso: string
): DiscoveredModel[] {
  const customList =
    provider === 'gemini' ? policy.approvedGeminiModels : policy.approvedGroqModels;

  const ids =
    customList && customList.length > 0
      ? customList
      : DEFAULT_APPROVED_MODELS.filter((m) => m.provider === provider).map((m) => m.id);

  return ids.map((id) => {
    const approval = resolveApproval(provider, id, policy);
    const entry = approval.entry;
    return {
      provider,
      id,
      displayName: entry?.displayName || id,
      contextWindow: entry?.defaultContextWindow ?? (provider === 'gemini' ? 1_048_576 : 131_072),
      outputTokenLimit: entry?.defaultOutputLimit ?? (provider === 'gemini' ? 65_536 : 8_192),
      supportedActions: provider === 'gemini' ? ['generateContent'] : ['chat.completions'],
      active: true,
      compatible: true,
      incompatibilityReason: null,
      approved: approval.approved,
      costTier: approval.costTier,
      supportsStructuredJson: entry?.supportsStructuredJson ?? true,
      supportsThinkingMinimal: entry?.supportsThinkingMinimal ?? provider === 'gemini',
      supportsReasoningEffort: entry?.supportsReasoningEffort ?? /gpt-oss/i.test(id),
      discoveredAt: nowIso,
    };
  });
}

function detectAuthFailureError(err: unknown): boolean {
  const status = (err as { status?: number; statusCode?: number })?.status ??
    (err as { statusCode?: number })?.statusCode;
  if (status === 401 || status === 403) return true;
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const body =
    err && typeof err === 'object' && typeof (err as { body?: unknown }).body === 'string'
      ? (err as { body: string }).body
      : '';
  return /API_KEY_INVALID|API key not valid|invalid api key|PERMISSION_DENIED|invalid_api_key/i.test(
    `${msg}\n${body}`
  );
}

export async function discoverGeminiModels(
  apiKey: string,
  policy: ModelRoutingPolicy = {},
  options?: { forceRefresh?: boolean; listModelsOverride?: () => Promise<Array<{
    name?: string;
    displayName?: string;
    inputTokenLimit?: number;
    outputTokenLimit?: number;
    supportedActions?: string[];
  }>> }
): Promise<DiscoveryCacheEntry> {
  const now = Date.now();
  const ttlMs = policy.discoveryTtlMs ?? DEFAULT_DISCOVERY_TTL_MS;
  const cached = discoveryCache.get('gemini');
  if (!options?.forceRefresh && cached && now < cached.expiresAt) {
    return cached;
  }

  const nowIso = new Date(now).toISOString();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const rawList = await Promise.race([
      (async () => {
        if (options?.listModelsOverride) {
          return options.listModelsOverride();
        }
        const ai = new GoogleGenAI({
          apiKey: apiKey.trim(),
          httpOptions: {
            headers: { 'User-Agent': 'aistudio-build' },
            timeout: DISCOVERY_TIMEOUT_MS,
          },
        });
        const pager = await ai.models.list();
        const collected: Array<{
          name?: string;
          displayName?: string;
          inputTokenLimit?: number;
          outputTokenLimit?: number;
          supportedActions?: string[];
        }> = [];
        for await (const model of pager) {
          collected.push({
            name: model.name,
            displayName: model.displayName,
            inputTokenLimit: model.inputTokenLimit,
            outputTokenLimit: model.outputTokenLimit,
            supportedActions: model.supportedActions,
          });
        }
        return collected;
      })(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error('Gemini model discovery timed out.'));
        }, DISCOVERY_TIMEOUT_MS);
      }),
    ]);

    const discovered: DiscoveredModel[] = [];
    for (const raw of rawList) {
      if (!raw.name) continue;
      const id = normalizeGeminiModelId(raw.name);
      const actions = Array.isArray(raw.supportedActions) ? raw.supportedActions : [];
      const compat = evaluateCompatibility('gemini', id, actions, true);
      const approval = resolveApproval('gemini', id, policy);
      const entry = approval.entry;

      discovered.push({
        provider: 'gemini',
        id,
        displayName: raw.displayName || entry?.displayName || id,
        contextWindow:
          typeof raw.inputTokenLimit === 'number' && raw.inputTokenLimit > 0
            ? raw.inputTokenLimit
            : entry?.defaultContextWindow ?? null,
        outputTokenLimit:
          typeof raw.outputTokenLimit === 'number' && raw.outputTokenLimit > 0
            ? raw.outputTokenLimit
            : entry?.defaultOutputLimit ?? null,
        supportedActions: actions,
        active: true,
        compatible: compat.compatible,
        incompatibilityReason: compat.reason,
        approved: approval.approved && compat.compatible,
        costTier: compat.compatible ? approval.costTier : 'unapproved',
        supportsStructuredJson: compat.compatible && (entry?.supportsStructuredJson ?? true),
        supportsThinkingMinimal: entry?.supportsThinkingMinimal ?? /flash-lite|3\.5-flash|3\.6-flash/i.test(id),
        supportsReasoningEffort: false,
        discoveredAt: nowIso,
      });

      modelHealthRegistry.recordDiscoveryCheck('gemini', id, nowIso);
    }

    if (discovered.length === 0) {
      throw new Error('Gemini model discovery returned an empty list.');
    }

    const result: DiscoveryCacheEntry = {
      provider: 'gemini',
      models: discovered,
      fetchedAt: now,
      expiresAt: now + ttlMs,
      source: 'live',
      lastError: null,
      authFailed: false,
    };
    discoveryCache.set('gemini', result);
    return result;
  } catch (err) {
    const authFailed = detectAuthFailureError(err);
    const reason = authFailed
      ? 'Authentication failed during Gemini model discovery.'
      : err instanceof Error
        ? err.message.slice(0, 140)
        : 'Gemini model discovery failed.';

    // Graceful fallback to last-known cached models or verified baseline allowlist
    const fallbackModels =
      cached && cached.models.length > 0 && !authFailed
        ? cached.models
        : buildBaselineModels('gemini', policy, nowIso);

    const fallbackEntry: DiscoveryCacheEntry = {
      provider: 'gemini',
      models: fallbackModels,
      fetchedAt: now,
      // Shorter TTL on error so recovery happens promptly without hammering discovery
      expiresAt: now + (authFailed ? 5 * 60 * 1000 : 60_000),
      source: cached && cached.source === 'live' && !authFailed ? 'live' : 'fallback-baseline',
      lastError: reason,
      authFailed,
    };
    discoveryCache.set('gemini', fallbackEntry);
    return fallbackEntry;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function discoverGroqModels(
  apiKey: string,
  policy: ModelRoutingPolicy = {},
  options?: { forceRefresh?: boolean; fetchImpl?: typeof fetch }
): Promise<DiscoveryCacheEntry> {
  const now = Date.now();
  const ttlMs = policy.discoveryTtlMs ?? DEFAULT_DISCOVERY_TTL_MS;
  const cached = discoveryCache.get('groq');
  if (!options?.forceRefresh && cached && now < cached.expiresAt) {
    return cached;
  }

  const nowIso = new Date(now).toISOString();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const doFetch = options?.fetchImpl ?? fetch;

  try {
    const response = await Promise.race([
      doFetch(GROQ_MODELS_URL, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error('Groq model discovery timed out.'));
        }, DISCOVERY_TIMEOUT_MS);
      }),
    ]);

    if (!response.ok) {
      const err = new Error(`Groq discovery returned HTTP ${response.status}.`);
      (err as { status?: number }).status = response.status;
      throw err;
    }

    const payload = (await response.json()) as {
      data?: Array<{
        id?: string;
        owned_by?: string;
        active?: boolean;
        context_window?: number;
        max_completion_tokens?: number;
      }>;
    };

    const rawList = Array.isArray(payload?.data) ? payload.data : [];
    const discovered: DiscoveredModel[] = [];

    for (const raw of rawList) {
      if (!raw.id || typeof raw.id !== 'string') continue;
      const id = raw.id.trim();
      const active = raw.active !== false;
      const compat = evaluateCompatibility('groq', id, ['chat.completions'], active);
      const approval = resolveApproval('groq', id, policy);
      const entry = approval.entry;

      discovered.push({
        provider: 'groq',
        id,
        displayName: entry?.displayName || id,
        contextWindow:
          typeof raw.context_window === 'number' && raw.context_window > 0
            ? raw.context_window
            : entry?.defaultContextWindow ?? null,
        outputTokenLimit:
          typeof raw.max_completion_tokens === 'number' && raw.max_completion_tokens > 0
            ? raw.max_completion_tokens
            : entry?.defaultOutputLimit ?? null,
        supportedActions: active ? ['chat.completions'] : [],
        active,
        compatible: compat.compatible,
        incompatibilityReason: compat.reason,
        approved: approval.approved && compat.compatible,
        costTier: compat.compatible ? approval.costTier : 'unapproved',
        supportsStructuredJson: compat.compatible && (entry?.supportsStructuredJson ?? true),
        supportsThinkingMinimal: false,
        supportsReasoningEffort: entry?.supportsReasoningEffort ?? /gpt-oss/i.test(id),
        discoveredAt: nowIso,
      });

      modelHealthRegistry.recordDiscoveryCheck('groq', id, nowIso);
    }

    if (discovered.length === 0) {
      throw new Error('Groq model discovery returned an empty list.');
    }

    const result: DiscoveryCacheEntry = {
      provider: 'groq',
      models: discovered,
      fetchedAt: now,
      expiresAt: now + ttlMs,
      source: 'live',
      lastError: null,
      authFailed: false,
    };
    discoveryCache.set('groq', result);
    return result;
  } catch (err) {
    const authFailed = detectAuthFailureError(err);
    const reason = authFailed
      ? 'Authentication failed during Groq model discovery.'
      : err instanceof Error
        ? err.message.slice(0, 140)
        : 'Groq model discovery failed.';

    const fallbackModels =
      cached && cached.models.length > 0 && !authFailed
        ? cached.models
        : buildBaselineModels('groq', policy, nowIso);

    const fallbackEntry: DiscoveryCacheEntry = {
      provider: 'groq',
      models: fallbackModels,
      fetchedAt: now,
      expiresAt: now + (authFailed ? 5 * 60 * 1000 : 60_000),
      source: cached && cached.source === 'live' && !authFailed ? 'live' : 'fallback-baseline',
      lastError: reason,
      authFailed,
    };
    discoveryCache.set('groq', fallbackEntry);
    return fallbackEntry;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function scoreCandidateModel(
  model: DiscoveredModel,
  task: AiTaskId,
  requiredContextTokens: number,
  now = Date.now()
): { eligible: boolean; score: number; inCooldown: boolean } {
  if (!model.active || !model.compatible || !model.approved || !model.supportsStructuredJson) {
    return { eligible: false, score: -1, inCooldown: false };
  }

  const ctx = model.contextWindow ?? 0;
  if (ctx > 0 && ctx < requiredContextTokens) {
    return { eligible: false, score: -1, inCooldown: false };
  }

  const entry = POLICY_MAP.get(healthKey(model.provider, model.id));
  const health = modelHealthRegistry.getRecord(model.provider, model.id);
  const inCooldown = modelHealthRegistry.isInCooldown(model.provider, model.id, now);

  let score = 0;

  // 1. Primary provider preference (Gemini primary, Groq fallback)
  score += model.provider === 'gemini' ? 40 : 0;

  // 2. Cost-tier preference (verified free tier highest)
  if (model.costTier === 'free-verified') score += 20;
  else if (model.costTier === 'free-policy-approved') score += 12;
  else if (model.costTier === 'paid-explicit') score += 2;

  // 3. Lightweight / Flash-Lite / Flash preference
  if (entry?.tier === 'flash-lite') score += 18;
  else if (entry?.tier === 'lightweight') score += 15;
  else if (entry?.tier === 'flash') score += 12;
  else score += 6;

  // 4. Task suitability weight
  score += entry?.taskWeights[task] ?? 10;

  // 5. Context capacity headroom bonus (especially helpful for summarization)
  if (task === 'transcript-summarization') {
    if (ctx >= 500_000) score += 10;
    else if (ctx >= 128_000) score += 6;
  } else if (ctx >= 100_000) {
    score += 3;
  }

  // 6. Health & recent latency adjustments
  if (health) {
    const attempts = health.totalSuccesses + health.totalFailures;
    if (attempts >= 2) {
      const successRate = health.totalSuccesses / attempts;
      score += Math.round((successRate - 0.5) * 14);
    }
    if (health.consecutiveFailures === 1) {
      score -= 10;
    }
    if (health.avgLatencyMs !== null) {
      if (health.avgLatencyMs < 1500) score += 6;
      else if (health.avgLatencyMs < 4000) score += 3;
      else if (health.avgLatencyMs > 10_000) score -= 6;
    }
  }

  if (inCooldown) {
    score -= 100;
  }

  return { eligible: true, score, inCooldown };
}

/**
 * Selects an ordered list of compatible, approved candidate models for a given task.
 * Excludes models in temporary cooldown unless every approved candidate is cooling down,
 * in which case at most one earliest-expiring non-auth-failed candidate is kept as a probe.
 */
export function selectCandidateModels(options: {
  task: AiTaskId;
  discoveredModels: DiscoveredModel[];
  estimatedInputTokens?: number;
  maxCandidates?: number;
  now?: number;
}): CandidateModel[] {
  const now = options.now ?? Date.now();
  const requiredContextTokens =
    (options.estimatedInputTokens ?? 1500) + MIN_TASK_OUTPUT_TOKENS[options.task];
  const maxCandidates = options.maxCandidates ?? DEFAULT_MAX_FALLBACK_ATTEMPTS;

  const healthy: CandidateModel[] = [];
  const cooling: CandidateModel[] = [];

  for (const model of options.discoveredModels) {
    const evalResult = scoreCandidateModel(model, options.task, requiredContextTokens, now);
    if (!evalResult.eligible) continue;

    const candidate: CandidateModel = {
      provider: model.provider,
      id: model.id,
      displayName: model.displayName,
      score: evalResult.score,
      costTier: model.costTier,
      contextWindow: model.contextWindow ?? 0,
      supportsStructuredJson: model.supportsStructuredJson,
      supportsThinkingMinimal: model.supportsThinkingMinimal,
      supportsReasoningEffort: model.supportsReasoningEffort,
      inCooldown: evalResult.inCooldown,
      avgLatencyMs: modelHealthRegistry.getRecord(model.provider, model.id)?.avgLatencyMs ?? null,
    };

    if (evalResult.inCooldown) {
      cooling.push(candidate);
    } else {
      healthy.push(candidate);
    }
  }

  healthy.sort((a, b) => b.score - a.score);

  if (healthy.length > 0) {
    return healthy.slice(0, maxCandidates);
  }

  // All approved candidates are in cooldown: allow at most 1 earliest-expiring probe
  // per provider (excluding auth-failed records) to allow self-recovery.
  const recoverable = cooling
    .filter((c) => {
      const rec = modelHealthRegistry.getRecord(c.provider, c.id);
      return rec?.lastErrorCode !== 'AUTH_ERROR';
    })
    .sort((a, b) => {
      const aUntil = modelHealthRegistry.getRecord(a.provider, a.id)?.cooldownUntil ?? 0;
      const bUntil = modelHealthRegistry.getRecord(b.provider, b.id)?.cooldownUntil ?? 0;
      return aUntil - bUntil;
    });

  return recoverable.slice(0, Math.min(2, maxCandidates));
}

export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  // Conservative ~3.5 chars per token estimate for planning context windows
  return Math.ceil(text.length / 3.5);
}

export function readRoutingPolicyFromEnv(
  env: Record<string, string | undefined>
): ModelRoutingPolicy {
  return {
    allowPaidModels: env.ALLOW_PAID_AI_MODELS === 'true',
    approvedGeminiModels: parseEnvModelList(env.APPROVED_GEMINI_MODELS),
    approvedGroqModels: parseEnvModelList(env.APPROVED_GROQ_MODELS),
  };
}
