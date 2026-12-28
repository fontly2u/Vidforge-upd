import { timingSafeEqual } from 'node:crypto';
import {
  AiTaskId,
  DiscoveredModel,
  discoverGeminiModels,
  discoverGroqModels,
  getDiscoveryCacheSnapshot,
  modelHealthRegistry,
  ModelRoutingPolicy,
  readRoutingPolicyFromEnv,
  selectCandidateModels,
} from './modelRegistry.ts';

export interface AiStatusConfig {
  adminToken?: string;
  geminiApiKey?: string;
  groqApiKey?: string;
  env?: Record<string, string | undefined>;
}

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

/**
 * Admin-protected backend status report (`GET /api/admin/ai-status`).
 * Never exposes API keys, raw credentials, or sensitive upstream errors.
 * Refuses all access unless AI_ADMIN_TOKEN is configured server-side.
 */
export async function handleAiStatusRequest(
  request: Request,
  config: AiStatusConfig
): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Only GET requests are allowed.' } }, 405);
  }

  const configuredToken = config.adminToken?.trim() || '';
  if (!configuredToken) {
    return jsonResponse(
      {
        error: {
          code: 'ADMIN_NOT_CONFIGURED',
          message: 'Model status endpoint is disabled until AI_ADMIN_TOKEN is configured server-side.',
        },
      },
      503
    );
  }

  const authHeader = request.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const suppliedToken = match ? match[1].trim() : '';
  if (!suppliedToken || !constantTimeEquals(suppliedToken, configuredToken)) {
    return jsonResponse(
      { error: { code: 'UNAUTHORIZED', message: 'Valid admin bearer token required.' } },
      401
    );
  }

  const url = new URL(request.url);
  const forceRefresh = url.searchParams.get('refresh') === '1';
  const policy: ModelRoutingPolicy = config.env ? readRoutingPolicyFromEnv(config.env) : {};
  const geminiKey = config.geminiApiKey?.trim() || '';
  const groqKey = config.groqApiKey?.trim() || '';

  const discovered: DiscoveredModel[] = [];
  if (geminiKey) {
    const entry = await discoverGeminiModels(geminiKey, policy, { forceRefresh });
    discovered.push(...entry.models);
  }
  if (groqKey) {
    const entry = await discoverGroqModels(groqKey, policy, { forceRefresh });
    discovered.push(...entry.models);
  }

  const tasks: AiTaskId[] = [
    'title-description',
    'transcript-summarization',
    'tag-generation',
  ];

  const preferredByTask = Object.fromEntries(
    tasks.map((task) => {
      const candidates = selectCandidateModels({
        task,
        discoveredModels: discovered,
        estimatedInputTokens: task === 'transcript-summarization' ? 6000 : 1500,
      });
      return [
        task,
        candidates.map((c) => ({
          provider: c.provider,
          model: c.id,
          costTier: c.costTier,
          score: c.score,
          inCooldown: c.inCooldown,
        })),
      ];
    })
  );

  const cacheSnapshot = getDiscoveryCacheSnapshot();
  const health = modelHealthRegistry.getSnapshot();
  const now = Date.now();

  const modelsInCooldown = health.records
    .filter((r) => r.cooldownUntil > now)
    .map((r) => ({
      provider: r.provider,
      model: r.model,
      lastErrorCode: r.lastErrorCode,
      cooldownUntil: new Date(r.cooldownUntil).toISOString(),
    }));

  return jsonResponse(
    {
      generatedAt: new Date(now).toISOString(),
      providers: {
        gemini: { configured: Boolean(geminiKey) },
        groq: { configured: Boolean(groqKey) },
      },
      costPolicy: {
        allowPaidModels: policy.allowPaidModels === true,
        customGeminiAllowlistCount: policy.approvedGeminiModels?.length ?? 0,
        customGroqAllowlistCount: policy.approvedGroqModels?.length ?? 0,
      },
      discovery: cacheSnapshot.map((entry) => ({
        provider: entry.provider,
        source: entry.source,
        lastDiscoveryTime: new Date(entry.fetchedAt).toISOString(),
        expiresAt: new Date(entry.expiresAt).toISOString(),
        authFailed: entry.authFailed,
        discoveredCount: entry.models.length,
        compatibleCount: entry.models.filter((m) => m.compatible).length,
        approvedCompatibleCount: entry.models.filter((m) => m.compatible && m.approved).length,
        status: entry.lastError ? 'degraded' : 'ok',
      })),
      compatibleModels: discovered
        .filter((m) => m.compatible)
        .map((m) => ({
          provider: m.provider,
          id: m.id,
          displayName: m.displayName,
          approved: m.approved,
          costTier: m.costTier,
          contextWindow: m.contextWindow,
          supportsStructuredJson: m.supportsStructuredJson,
        })),
      preferredByTask,
      lastSuccessfulRequest: health.lastSuccessfulRequest,
      modelsInCooldown,
      modelHealth: health.records.map((r) => ({
        provider: r.provider,
        model: r.model,
        totalSuccesses: r.totalSuccesses,
        totalFailures: r.totalFailures,
        consecutiveFailures: r.consecutiveFailures,
        avgLatencyMs: r.avgLatencyMs,
        lastErrorCode: r.lastErrorCode,
        lastSuccessAt: r.lastSuccessAt,
        lastFailureAt: r.lastFailureAt,
        lastDiscoveryCheckAt: r.lastDiscoveryCheckAt,
      })),
    },
    200
  );
}
