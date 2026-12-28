import { createHash, timingSafeEqual } from 'node:crypto';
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
import { SENSITIVE_JSON_HEADERS } from './httpHeaders.ts';
import {
  isAdminAuthLockedOut,
  recordAdminAuthFailure,
  SecurityGuardOptions,
} from './securityGuard.ts';

export const MIN_ADMIN_TOKEN_LENGTH = 32;
const MAX_SUPPLIED_ADMIN_TOKEN_LENGTH = 512;

export interface AiStatusConfig {
  adminToken?: string;
  geminiApiKey?: string;
  groqApiKey?: string;
  env?: Record<string, string | undefined>;
  trustedIp?: string;
  allowDevBypass?: boolean;
  fetchImpl?: typeof fetch;
  nowMs?: () => number;
}

const JSON_HEADERS = {
  ...SENSITIVE_JSON_HEADERS,
};

/**
 * Compares two strings in constant time without leaking input length by
 * hashing both values with SHA-256 to fixed 32-byte digests prior to timingSafeEqual.
 */
export function constantTimeTokenEquals(a: string, b: string): boolean {
  const digestA = createHash('sha256').update(a, 'utf8').digest();
  const digestB = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(digestA, digestB);
}

function jsonResponse(
  body: unknown,
  status: number,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...JSON_HEADERS,
      ...extraHeaders,
    },
  });
}

/**
 * Admin-protected backend status report (`GET /api/admin/ai-status`).
 * Never exposes API keys, raw credentials, or sensitive upstream errors.
 * Enforces a minimum 32-character server token, SHA-256 constant-time verification,
 * failed-authentication rate limiting, safe URL parsing, and fail-closed configuration.
 */
export async function handleAiStatusRequest(
  request: Request,
  config: AiStatusConfig
): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse(
      { error: { code: 'METHOD_NOT_ALLOWED', message: 'Only GET requests are allowed.' } },
      405,
      { Allow: 'GET' }
    );
  }

  const configuredToken = config.adminToken?.trim() || '';
  if (!configuredToken || configuredToken.length < MIN_ADMIN_TOKEN_LENGTH) {
    return jsonResponse(
      {
        error: {
          code: 'ADMIN_NOT_CONFIGURED',
          message: 'Admin status endpoint is temporarily unavailable.',
        },
      },
      503
    );
  }

  const guardOptions: SecurityGuardOptions = {
    env: config.env ?? {},
    trustedIp: config.trustedIp,
    allowDevBypass: config.allowDevBypass,
    fetchImpl: config.fetchImpl,
    nowMs: config.nowMs,
  };

  const lockCheck = await isAdminAuthLockedOut(request, guardOptions);
  if (lockCheck.locked) {
    return lockCheck.response;
  }

  const authHeader = request.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const suppliedToken = match ? match[1].trim() : '';

  const isWithinBounds = suppliedToken.length <= MAX_SUPPLIED_ADMIN_TOKEN_LENGTH;
  const tokenMatches = isWithinBounds
    ? constantTimeTokenEquals(suppliedToken, configuredToken)
    : false;
  const isAuthorized = suppliedToken.length > 0 && tokenMatches;

  if (!isAuthorized) {
    const lockoutResponse = await recordAdminAuthFailure(request, guardOptions);
    if (lockoutResponse) {
      return lockoutResponse;
    }
    return jsonResponse(
      { error: { code: 'UNAUTHORIZED', message: 'Authentication failed.' } },
      401
    );
  }

  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return jsonResponse(
      { error: { code: 'INVALID_URL', message: 'Malformed request URL.' } },
      400
    );
  }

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
  const now = (config.nowMs ?? Date.now)();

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
