import { createHash, randomUUID } from 'node:crypto';
import { SENSITIVE_JSON_HEADERS } from './httpHeaders.ts';

export type SecurityEndpointId =
  | 'transcript'
  | 'summarize-transcript'
  | 'generate-title-description'
  | 'generate-tags'
  | 'youtube-metadata'
  | 'admin-ai-status'
  | 'security-config';

export type EndpointCostTier = 'high' | 'medium' | 'low' | 'admin';

export interface EndpointSecurityPolicy {
  id: SecurityEndpointId;
  method: 'GET' | 'POST';
  costTier: EndpointCostTier;
  requiresTurnstile: boolean;
  turnstileAction?: string;
  defaultMaxRequests: number;
  defaultWindowSeconds: number;
  maxEnvVar: string;
  windowEnvVar: string;
  maxBodyBytes?: number;
}

export const ENDPOINT_SECURITY_POLICIES: Record<SecurityEndpointId, EndpointSecurityPolicy> = {
  transcript: {
    id: 'transcript',
    method: 'POST',
    costTier: 'high',
    requiresTurnstile: true,
    turnstileAction: 'transcript',
    defaultMaxRequests: 5,
    defaultWindowSeconds: 600,
    maxEnvVar: 'RATE_LIMIT_TRANSCRIPT_MAX',
    windowEnvVar: 'RATE_LIMIT_TRANSCRIPT_WINDOW_SEC',
    maxBodyBytes: 4_096,
  },
  'summarize-transcript': {
    id: 'summarize-transcript',
    method: 'POST',
    costTier: 'high',
    requiresTurnstile: true,
    turnstileAction: 'summarize_transcript',
    defaultMaxRequests: 8,
    defaultWindowSeconds: 600,
    maxEnvVar: 'RATE_LIMIT_SUMMARIZE_MAX',
    windowEnvVar: 'RATE_LIMIT_SUMMARIZE_WINDOW_SEC',
    maxBodyBytes: 200_000,
  },
  'generate-title-description': {
    id: 'generate-title-description',
    method: 'POST',
    costTier: 'medium',
    requiresTurnstile: true,
    turnstileAction: 'generate_title_description',
    defaultMaxRequests: 15,
    defaultWindowSeconds: 600,
    maxEnvVar: 'RATE_LIMIT_TITLE_DESC_MAX',
    windowEnvVar: 'RATE_LIMIT_TITLE_DESC_WINDOW_SEC',
    maxBodyBytes: 16_384,
  },
  'generate-tags': {
    id: 'generate-tags',
    method: 'POST',
    costTier: 'medium',
    requiresTurnstile: true,
    turnstileAction: 'generate_tags',
    defaultMaxRequests: 20,
    defaultWindowSeconds: 600,
    maxEnvVar: 'RATE_LIMIT_TAGS_MAX',
    windowEnvVar: 'RATE_LIMIT_TAGS_WINDOW_SEC',
    maxBodyBytes: 4_096,
  },
  'youtube-metadata': {
    id: 'youtube-metadata',
    method: 'GET',
    costTier: 'low',
    requiresTurnstile: false,
    defaultMaxRequests: 45,
    defaultWindowSeconds: 600,
    maxEnvVar: 'RATE_LIMIT_METADATA_MAX',
    windowEnvVar: 'RATE_LIMIT_METADATA_WINDOW_SEC',
  },
  'admin-ai-status': {
    id: 'admin-ai-status',
    method: 'GET',
    costTier: 'admin',
    requiresTurnstile: false,
    defaultMaxRequests: 20,
    defaultWindowSeconds: 600,
    maxEnvVar: 'RATE_LIMIT_ADMIN_MAX',
    windowEnvVar: 'RATE_LIMIT_ADMIN_WINDOW_SEC',
  },
  'security-config': {
    id: 'security-config',
    method: 'GET',
    costTier: 'low',
    requiresTurnstile: false,
    defaultMaxRequests: 60,
    defaultWindowSeconds: 600,
    maxEnvVar: 'RATE_LIMIT_CONFIG_MAX',
    windowEnvVar: 'RATE_LIMIT_CONFIG_WINDOW_SEC',
  },
};

export interface SecurityGuardOptions {
  env?: Record<string, string | undefined>;
  /** Trusted connection IP provided by Netlify context (`context.ip`) or Node socket (`req.socket.remoteAddress`). */
  trustedIp?: string;
  /** Explicitly controls whether local non-production dev bypass is permitted when Redis/Turnstile env vars are unset. Must NEVER be true in Netlify production functions. */
  allowDevBypass?: boolean;
  /** Optional fetch implementation override for automated tests. */
  fetchImpl?: typeof fetch;
  /** Optional clock override for deterministic unit tests. */
  nowMs?: () => number;
}

export type SecurityGatewayResult =
  | {
      ok: true;
      clientIpHash: string;
      request: Request;
      bodyText?: string;
      rateLimitMode: 'upstash-redis' | 'dev-memory-fallback';
      turnstileMode: 'verified' | 'not-required' | 'dev-bypass';
    }
  | {
      ok: false;
      response: Response;
    };

const TURNSTILE_SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const UPSTASH_TIMEOUT_MS = 2_500;
const TURNSTILE_TIMEOUT_MS = 5_000;
const TURNSTILE_REPLAY_TTL_SEC = 300;
const MAX_TURNSTILE_TOKEN_LENGTH = 2_048;

const SECURITY_JSON_HEADERS: Record<string, string> = {
  ...SENSITIVE_JSON_HEADERS,
};

/**
 * Atomic Lua sliding-window rate limiter executed inside Redis via Upstash REST.
 * Prevents concurrent race conditions because ZREMRANGEBYSCORE, ZCARD, ZADD, and PEXPIRE
 * execute as a single atomic Redis transaction.
 */
const LUA_SLIDING_WINDOW_SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
local cutoff = now - window

redis.call('ZREMRANGEBYSCORE', key, '-inf', cutoff)
local count = redis.call('ZCARD', key)

if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local resetMs = window
  if oldest and oldest[2] then
    resetMs = math.max(1000, (tonumber(oldest[2]) + window) - now)
  end
  redis.call('PEXPIRE', key, window)
  return {0, 0, resetMs}
end

redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
local remaining = limit - (count + 1)
return {1, remaining, window}
`.trim();

const LUA_CHECK_WINDOW_SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local cutoff = now - window

redis.call('ZREMRANGEBYSCORE', key, '-inf', cutoff)
local count = redis.call('ZCARD', key)

if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local resetMs = window
  if oldest and oldest[2] then
    resetMs = math.max(1000, (tonumber(oldest[2]) + window) - now)
  end
  return {0, 0, resetMs}
end

return {1, limit - count, window}
`.trim();

const DEFAULT_ADMIN_FAILED_AUTH_MAX = 5;
const DEFAULT_ADMIN_FAILED_AUTH_WINDOW_SEC = 900;

// Bounded dev-only fallback stores (never used as production distributed rate limiting)
const devSlidingWindowStore = new Map<string, number[]>();
const devReplayTokenStore = new Map<string, number>();

export function clearDevSecurityStoresForTests(): void {
  devSlidingWindowStore.clear();
  devReplayTokenStore.clear();
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function securityErrorResponse(
  status: number,
  code: string,
  message: string,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(
    JSON.stringify({ error: { code, message } }),
    {
      status,
      headers: {
        ...SECURITY_JSON_HEADERS,
        ...extraHeaders,
      },
    }
  );
}

/**
 * Incrementally reads a Request body while strictly enforcing a UTF-8 byte cap.
 * Prevents unbounded buffering into memory when Content-Length is omitted or forged.
 */
export async function readRequestTextWithByteLimit(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; text: string; byteLength: number } | { ok: false; reason: 'too_large' | 'read_error' }> {
  const declared = request.headers.get('content-length');
  if (declared) {
    const parsedLen = Number(declared);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      return { ok: false, reason: 'too_large' };
    }
  }

  if (!request.body) {
    try {
      const text = await request.text();
      const byteLength = new TextEncoder().encode(text).byteLength;
      if (byteLength > maxBytes) {
        return { ok: false, reason: 'too_large' };
      }
      return { ok: true, text, byteLength };
    } catch {
      return { ok: false, reason: 'read_error' };
    }
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, reason: 'too_large' };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: 'read_error' };
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore if already released/cancelled
    }
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const part of chunks) {
    merged.set(part, offset);
    offset += part.byteLength;
  }

  return {
    ok: true,
    text: new TextDecoder('utf-8', { fatal: false }).decode(merged),
    byteLength: totalBytes,
  };
}

function parsePositiveInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    return fallback;
  }
  return parsed;
}

export function resolveEndpointRateLimit(
  policy: EndpointSecurityPolicy,
  env: Record<string, string | undefined>
): { maxRequests: number; windowSeconds: number } {
  return {
    maxRequests: parsePositiveInt(env[policy.maxEnvVar], policy.defaultMaxRequests, 1, 10_000),
    windowSeconds: parsePositiveInt(env[policy.windowEnvVar], policy.defaultWindowSeconds, 10, 86_400),
  };
}

function normalizeIpCandidate(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let cleaned = raw.trim();
  if (!cleaned || cleaned.length > 64) return null;

  if (cleaned.startsWith('::ffff:')) {
    cleaned = cleaned.slice(7);
  }
  // Strip zone id if present
  const zoneIdx = cleaned.indexOf('%');
  if (zoneIdx !== -1) {
    cleaned = cleaned.slice(0, zoneIdx);
  }
  // Strip IPv4 :port if present
  if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(cleaned)) {
    cleaned = cleaned.split(':')[0];
  }

  // Strict IPv4 or IPv6 character check
  const isIpv4 = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(cleaned);
  const isIpv6 = /^[0-9a-fA-F:]{2,45}$/.test(cleaned) && cleaned.includes(':');
  if (!isIpv4 && !isIpv6) return null;

  return cleaned.toLowerCase();
}

/**
 * Extracts a trusted client IP.
 * NEVER reads spoofable client-supplied headers like `X-Forwarded-For`,
 * `X-Real-IP`, `True-Client-IP`, or `Client-IP`.
 * Uses only Netlify's network-boundary `x-nf-client-connection-ip` header
 * or the platform-provided `trustedIp` (`context.ip` / socket remoteAddress).
 */
export function extractTrustedClientIp(request: Request, trustedIp?: string): string {
  const fromNetlifyHeader = normalizeIpCandidate(request.headers.get('x-nf-client-connection-ip'));
  if (fromNetlifyHeader) return fromNetlifyHeader;

  const fromPlatformContext = normalizeIpCandidate(trustedIp);
  if (fromPlatformContext) return fromPlatformContext;

  // Deterministic shared fallback bucket so requests without a trusted IP
  // cannot evade rate limits by spoofing headers.
  return 'unverified-client-bucket';
}

export function isLocalDevBypassAllowed(
  options: SecurityGuardOptions,
  env: Record<string, string | undefined>
): boolean {
  if (options.allowDevBypass !== true) return false;
  if (env.SECURITY_ENFORCE_IN_DEV === 'true') return false;
  if (env.NETLIFY === 'true') return false;
  if (env.CONTEXT === 'production' || env.CONTEXT === 'deploy-preview' || env.CONTEXT === 'branch-deploy') {
    return false;
  }
  if (env.NODE_ENV === 'production') return false;
  return true;
}

function isValidUpstashUrl(rawUrl: string, allowLocalHttp: boolean): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return true;
    return allowLocalHttp && parsed.protocol === 'http:' && parsed.hostname === 'localhost';
  } catch {
    return false;
  }
}

async function runUpstashCommand(
  redisUrl: string,
  redisToken: string,
  command: string[],
  fetchImpl: typeof fetch,
  allowLocalHttp = false
): Promise<{ ok: true; result: unknown } | { ok: false; kind: 'auth' | 'unavailable' }> {
  const cleanBaseUrl = redisUrl.trim().replace(/\/+$/, '');
  if (!isValidUpstashUrl(cleanBaseUrl, allowLocalHttp) || !redisToken.trim()) {
    return { ok: false, kind: 'auth' };
  }

  try {
    const response = await fetchImpl(cleanBaseUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${redisToken.trim()}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(UPSTASH_TIMEOUT_MS),
    });

    if (response.status === 401 || response.status === 403) {
      return { ok: false, kind: 'auth' };
    }

    if (!response.ok) {
      return { ok: false, kind: 'unavailable' };
    }

    const payload = (await response.json()) as { result?: unknown; error?: unknown };
    if (payload && typeof payload.error === 'string' && payload.error.length > 0) {
      if (/WRONGPASS|NOAUTH|NOPERM|invalid/i.test(payload.error)) {
        return { ok: false, kind: 'auth' };
      }
      return { ok: false, kind: 'unavailable' };
    }

    return { ok: true, result: payload?.result };
  } catch {
    return { ok: false, kind: 'unavailable' };
  }
}

function checkDevMemorySlidingWindow(
  key: string,
  limit: number,
  windowMs: number,
  now: number
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const cutoff = now - windowMs;
  const existing = (devSlidingWindowStore.get(key) ?? []).filter((ts) => ts > cutoff);

  if (existing.length >= limit) {
    devSlidingWindowStore.set(key, existing);
    const oldest = existing[0] ?? now;
    const retryMs = Math.max(1000, oldest + windowMs - now);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil(retryMs / 1000)),
    };
  }

  existing.push(now);
  devSlidingWindowStore.set(key, existing);

  // Prevent unbounded growth in long-lived dev processes
  if (devSlidingWindowStore.size > 2_000) {
    for (const [entryKey, timestamps] of devSlidingWindowStore.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        devSlidingWindowStore.delete(entryKey);
      }
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, limit - existing.length),
    retryAfterSeconds: Math.max(1, Math.ceil(windowMs / 1000)),
  };
}

async function checkDistributedRateLimit(options: {
  policy: EndpointSecurityPolicy;
  clientIpHash: string;
  env: Record<string, string | undefined>;
  devBypassAllowed: boolean;
  fetchImpl: typeof fetch;
  nowMs: () => number;
}): Promise<
  | { ok: true; mode: 'upstash-redis' | 'dev-memory-fallback'; remaining: number }
  | { ok: false; response: Response }
> {
  const { maxRequests, windowSeconds } = resolveEndpointRateLimit(options.policy, options.env);
  const windowMs = windowSeconds * 1000;
  const now = options.nowMs();
  const key = `vf:rl:${options.policy.id}:${options.clientIpHash}`;

  const redisUrl = options.env.UPSTASH_REDIS_REST_URL?.trim() || '';
  const redisToken = options.env.UPSTASH_REDIS_REST_TOKEN?.trim() || '';

  if (!redisUrl || !redisToken) {
    if (options.devBypassAllowed && !redisUrl && !redisToken) {
      const devCheck = checkDevMemorySlidingWindow(key, maxRequests, windowMs, now);
      if (!devCheck.allowed) {
        return {
          ok: false,
          response: securityErrorResponse(
            429,
            'RATE_LIMIT_EXCEEDED',
            `Too many requests. Please wait ${devCheck.retryAfterSeconds} seconds before trying again.`,
            { 'Retry-After': String(devCheck.retryAfterSeconds) }
          ),
        };
      }
      return { ok: true, mode: 'dev-memory-fallback', remaining: devCheck.remaining };
    }

    return {
      ok: false,
      response: securityErrorResponse(
        503,
        'SECURITY_UNAVAILABLE',
        'Rate-limiting protection is not configured properly. Please try again later.'
      ),
    };
  }

  const memberId = `${now}-${randomUUID()}`;
  const upstash = await runUpstashCommand(
    redisUrl,
    redisToken,
    ['EVAL', LUA_SLIDING_WINDOW_SCRIPT, '1', key, String(now), String(windowMs), String(maxRequests), memberId],
    options.fetchImpl,
    options.devBypassAllowed
  );

  if (!upstash.ok) {
    return {
      ok: false,
      response: securityErrorResponse(
        503,
        'SECURITY_UNAVAILABLE',
        'Security rate-limiting service is temporarily unavailable. Please try again shortly.'
      ),
    };
  }

  const tuple = Array.isArray(upstash.result) ? upstash.result : null;
  if (!tuple || tuple.length < 3) {
    return {
      ok: false,
      response: securityErrorResponse(
        503,
        'SECURITY_UNAVAILABLE',
        'Security rate-limiting service returned an unexpected response. Please try again shortly.'
      ),
    };
  }

  const allowed = Number(tuple[0]) === 1;
  const remaining = Math.max(0, Number(tuple[1]) || 0);
  const resetMs = Math.max(1000, Number(tuple[2]) || windowMs);
  const retryAfterSeconds = Math.max(1, Math.ceil(resetMs / 1000));

  if (!allowed) {
    return {
      ok: false,
      response: securityErrorResponse(
        429,
        'RATE_LIMIT_EXCEEDED',
        `Too many requests. Please wait ${retryAfterSeconds} seconds before trying again.`,
        { 'Retry-After': String(retryAfterSeconds) }
      ),
    };
  }

  return { ok: true, mode: 'upstash-redis', remaining };
}

function resolveAllowedTurnstileHostnames(
  request: Request,
  env: Record<string, string | undefined>
): Set<string> {
  const allowed = new Set<string>();

  const explicitList = env.ALLOWED_TURNSTILE_HOSTNAMES;
  if (explicitList && explicitList.trim()) {
    for (const part of explicitList.split(',')) {
      const host = part.trim().toLowerCase().replace(/:\d+$/, '');
      if (host) allowed.add(host);
    }
    return allowed;
  }

  const tryAddUrlHost = (raw?: string) => {
    if (!raw || !raw.trim()) return;
    try {
      const parsed = new URL(raw.trim());
      if (parsed.hostname) allowed.add(parsed.hostname.toLowerCase());
    } catch {
      // Ignore malformed env URL
    }
  };

  tryAddUrlHost(env.VITE_SITE_URL);
  tryAddUrlHost(env.URL);
  tryAddUrlHost(env.DEPLOY_PRIME_URL);

  const reqHostHeader = request.headers.get('host');
  if (reqHostHeader && reqHostHeader.trim()) {
    const cleanHost = reqHostHeader.trim().toLowerCase().replace(/:\d+$/, '');
    if (cleanHost) allowed.add(cleanHost);
  }

  try {
    const reqUrl = new URL(request.url);
    if (reqUrl.hostname) allowed.add(reqUrl.hostname.toLowerCase());
  } catch {
    // Ignore malformed request URL
  }

  return allowed;
}

async function reserveTurnstileReplayToken(options: {
  tokenHash: string;
  env: Record<string, string | undefined>;
  devBypassAllowed: boolean;
  fetchImpl: typeof fetch;
  nowMs: () => number;
}): Promise<{ ok: true } | { ok: false; reason: 'reused' | 'unavailable' }> {
  const now = options.nowMs();
  const redisUrl = options.env.UPSTASH_REDIS_REST_URL?.trim() || '';
  const redisToken = options.env.UPSTASH_REDIS_REST_TOKEN?.trim() || '';
  const key = `vf:ts:${options.tokenHash}`;

  if (!redisUrl || !redisToken) {
    if (options.devBypassAllowed && !redisUrl && !redisToken) {
      for (const [k, exp] of devReplayTokenStore.entries()) {
        if (exp <= now) devReplayTokenStore.delete(k);
      }
      const existingExp = devReplayTokenStore.get(key);
      if (existingExp && existingExp > now) {
        return { ok: false, reason: 'reused' };
      }
      devReplayTokenStore.set(key, now + TURNSTILE_REPLAY_TTL_SEC * 1000);
      return { ok: true };
    }
    return { ok: false, reason: 'unavailable' };
  }

  const res = await runUpstashCommand(
    redisUrl,
    redisToken,
    ['SET', key, '1', 'NX', 'EX', String(TURNSTILE_REPLAY_TTL_SEC)],
    options.fetchImpl,
    options.devBypassAllowed
  );

  if (!res.ok) {
    return { ok: false, reason: 'unavailable' };
  }

  if (res.result !== 'OK') {
    return { ok: false, reason: 'reused' };
  }

  return { ok: true };
}

async function verifyTurnstile(options: {
  request: Request;
  policy: EndpointSecurityPolicy;
  token: string;
  clientIp: string;
  env: Record<string, string | undefined>;
  devBypassAllowed: boolean;
  fetchImpl: typeof fetch;
  nowMs: () => number;
}): Promise<{ ok: true; mode: 'verified' | 'dev-bypass' } | { ok: false; response: Response }> {
  const secretKey = options.env.TURNSTILE_SECRET_KEY?.trim() || '';

  if (!secretKey) {
    if (options.devBypassAllowed) {
      return { ok: true, mode: 'dev-bypass' };
    }
    return {
      ok: false,
      response: securityErrorResponse(
        503,
        'SECURITY_UNAVAILABLE',
        'Bot verification is not configured on the server. Please try again later.'
      ),
    };
  }

  const cleanToken = options.token.trim();
  if (!cleanToken) {
    return {
      ok: false,
      response: securityErrorResponse(
        403,
        'TURNSTILE_REQUIRED',
        'Human verification is required before running this tool. Please complete the check and try again.'
      ),
    };
  }

  if (cleanToken.length > MAX_TURNSTILE_TOKEN_LENGTH) {
    return {
      ok: false,
      response: securityErrorResponse(
        403,
        'TURNSTILE_FAILED',
        'Invalid verification token. Please retry the check and submit again.'
      ),
    };
  }

  const tokenHash = sha256Hex(cleanToken);
  const replayCheck = await reserveTurnstileReplayToken({
    tokenHash,
    env: options.env,
    devBypassAllowed: options.devBypassAllowed,
    fetchImpl: options.fetchImpl,
    nowMs: options.nowMs,
  });

  if (!replayCheck.ok) {
    if (replayCheck.reason === 'reused') {
      return {
        ok: false,
        response: securityErrorResponse(
          403,
          'TURNSTILE_TOKEN_REUSED',
          'That verification token has already been used. Please refresh the check and try again.'
        ),
      };
    }
    return {
      ok: false,
      response: securityErrorResponse(
        503,
        'SECURITY_UNAVAILABLE',
        'Security verification service is temporarily unavailable. Please try again shortly.'
      ),
    };
  }

  const form = new URLSearchParams();
  form.set('secret', secretKey);
  form.set('response', cleanToken);
  if (options.clientIp && options.clientIp !== 'unverified-client-bucket') {
    form.set('remoteip', options.clientIp);
  }

  let verifyRes: Response;
  try {
    verifyRes = await options.fetchImpl(TURNSTILE_SITEVERIFY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: form.toString(),
      signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS),
    });
  } catch {
    return {
      ok: false,
      response: securityErrorResponse(
        503,
        'SECURITY_UNAVAILABLE',
        'Unable to reach the verification service right now. Please try again shortly.'
      ),
    };
  }

  if (!verifyRes.ok) {
    return {
      ok: false,
      response: securityErrorResponse(
        503,
        'SECURITY_UNAVAILABLE',
        'Verification service returned a temporary error. Please try again shortly.'
      ),
    };
  }

  let siteverify: {
    success?: boolean;
    hostname?: string;
    action?: string;
    'error-codes'?: string[];
  };
  try {
    siteverify = (await verifyRes.json()) as typeof siteverify;
  } catch {
    return {
      ok: false,
      response: securityErrorResponse(
        503,
        'SECURITY_UNAVAILABLE',
        'Verification service returned an unreadable response. Please try again.'
      ),
    };
  }

  if (!siteverify || siteverify.success !== true) {
    const errorCodes = Array.isArray(siteverify?.['error-codes']) ? siteverify['error-codes'] : [];
    const isExpiredOrDuplicate = errorCodes.includes('timeout-or-duplicate');
    return {
      ok: false,
      response: securityErrorResponse(
        403,
        isExpiredOrDuplicate ? 'TURNSTILE_EXPIRED' : 'TURNSTILE_FAILED',
        isExpiredOrDuplicate
          ? 'Verification expired or was already submitted. Please verify again and retry.'
          : 'Human verification failed. Please complete the verification check and try again.'
      ),
    };
  }

  // Validate action when returned by Cloudflare
  if (
    options.policy.turnstileAction &&
    typeof siteverify.action === 'string' &&
    siteverify.action.trim().length > 0 &&
    siteverify.action.trim() !== options.policy.turnstileAction
  ) {
    return {
      ok: false,
      response: securityErrorResponse(
        403,
        'TURNSTILE_FAILED',
        'Verification token action mismatch. Please refresh the check and try again.'
      ),
    };
  }

  // Validate hostname against configured site/request hostnames when provided
  if (typeof siteverify.hostname === 'string' && siteverify.hostname.trim().length > 0) {
    const returnedHost = siteverify.hostname.trim().toLowerCase().replace(/:\d+$/, '');
    const allowedHosts = resolveAllowedTurnstileHostnames(options.request, options.env);
    if (allowedHosts.size > 0 && !allowedHosts.has(returnedHost)) {
      return {
        ok: false,
        response: securityErrorResponse(
          403,
          'TURNSTILE_FAILED',
          'Verification token hostname mismatch. Please reload the page and try again.'
        ),
      };
    }
  }

  return { ok: true, mode: 'verified' };
}

/**
 * Shared Security Gateway enforced across all Netlify Functions and Vite dev endpoints.
 * Order of enforcement:
 * 1. HTTP method validation
 * 2. Fast Content-Length check (POST)
 * 3. Trusted client IP extraction
 * 4. Distributed sliding-window rate limit
 * 5. Safe body read & JSON check (POST)
 * 6. Server-side Turnstile verification + replay check (where required)
 */
export async function enforceSecurityGateway(
  request: Request,
  endpointId: SecurityEndpointId,
  options: SecurityGuardOptions = {}
): Promise<SecurityGatewayResult> {
  const policy = ENDPOINT_SECURITY_POLICIES[endpointId];
  const env = options.env ?? {};
  const fetchImpl = options.fetchImpl ?? fetch;
  const nowMs = options.nowMs ?? (() => Date.now());
  const devBypassAllowed = isLocalDevBypassAllowed(options, env);

  // 1. HTTP method validation
  if (request.method !== policy.method) {
    return {
      ok: false,
      response: securityErrorResponse(
        405,
        'METHOD_NOT_ALLOWED',
        `Only ${policy.method} requests are allowed.`,
        { Allow: policy.method }
      ),
    };
  }

  // 2. Fast Content-Length check before touching rate-limit or reading body
  const maxBodyBytes = policy.maxBodyBytes;
  if (policy.method === 'POST' && maxBodyBytes) {
    const contentLengthHeader = request.headers.get('content-length');
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (Number.isFinite(contentLength) && contentLength > maxBodyBytes) {
        return {
          ok: false,
          response: securityErrorResponse(
            413,
            'PAYLOAD_TOO_LARGE',
            'Request body exceeds the maximum allowed size.'
          ),
        };
      }
    }
  }

  // 3. Trusted client IP identification
  const clientIp = extractTrustedClientIp(request, options.trustedIp);
  const clientIpHash = sha256Hex(clientIp).slice(0, 24);

  // 4. Distributed sliding-window rate limiting
  const rateCheck = await checkDistributedRateLimit({
    policy,
    clientIpHash,
    env,
    devBypassAllowed,
    fetchImpl,
    nowMs,
  });

  if (!rateCheck.ok) {
    return { ok: false, response: rateCheck.response };
  }

  // 5. Read & validate POST body size + extract Turnstile token
  let bodyText: string | undefined;
  let bodyTurnstileToken = '';
  let downstreamRequest = request;

  if (policy.method === 'POST') {
    const bodyCap = maxBodyBytes ?? 200_000;
    const readResult = await readRequestTextWithByteLimit(request, bodyCap);
    if (!readResult.ok) {
      if (readResult.reason === 'too_large') {
        return {
          ok: false,
          response: securityErrorResponse(
            413,
            'PAYLOAD_TOO_LARGE',
            'Request body exceeds the maximum allowed size.'
          ),
        };
      }
      return {
        ok: false,
        response: securityErrorResponse(400, 'INVALID_INPUT', 'Unable to read request body.'),
      };
    }

    bodyText = readResult.text;

    let parsedObj: Record<string, unknown> | null = null;
    try {
      const parsed = JSON.parse(bodyText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {
          ok: false,
          response: securityErrorResponse(
            400,
            'INVALID_INPUT',
            'Request body must be a JSON object.'
          ),
        };
      }
      parsedObj = parsed as Record<string, unknown>;
    } catch {
      return {
        ok: false,
        response: securityErrorResponse(400, 'INVALID_INPUT', 'Request body must be valid JSON.'),
      };
    }

    if (typeof parsedObj.turnstileToken === 'string') {
      bodyTurnstileToken = parsedObj.turnstileToken.trim();
    }

    // Reconstruct a fresh Request so downstream handlers can read `request.text()` / `request.json()` cleanly
    // while preserving client-disconnect cancellation via `request.signal`.
    downstreamRequest = new Request(request.url, {
      method: request.method,
      headers: request.headers,
      body: bodyText,
      signal: request.signal,
    });
  }

  // 6. Cloudflare Turnstile verification where required
  let turnstileMode: 'verified' | 'not-required' | 'dev-bypass' = 'not-required';
  if (policy.requiresTurnstile) {
    const headerToken = (request.headers.get('x-turnstile-token') || '').trim();
    const token = headerToken || bodyTurnstileToken;

    const turnstileCheck = await verifyTurnstile({
      request,
      policy,
      token,
      clientIp,
      env,
      devBypassAllowed,
      fetchImpl,
      nowMs,
    });

    if (!turnstileCheck.ok) {
      return { ok: false, response: turnstileCheck.response };
    }
    turnstileMode = turnstileCheck.mode;
  }

  return {
    ok: true,
    clientIpHash,
    request: downstreamRequest,
    bodyText,
    rateLimitMode: rateCheck.mode,
    turnstileMode,
  };
}

export function buildPublicSecurityConfig(env: Record<string, string | undefined>): {
  turnstileEnabled: boolean;
  siteKey: string | null;
} {
  const siteKey = (env.TURNSTILE_SITE_KEY || env.VITE_TURNSTILE_SITE_KEY || '').trim();
  const secretKey = (env.TURNSTILE_SECRET_KEY || '').trim();
  const enabled = Boolean(siteKey && secretKey);
  return {
    turnstileEnabled: enabled,
    siteKey: enabled ? siteKey : null,
  };
}

function resolveAdminFailedAuthPolicy(env: Record<string, string | undefined>): {
  maxAttempts: number;
  windowSeconds: number;
} {
  return {
    maxAttempts: parsePositiveInt(
      env.RATE_LIMIT_ADMIN_FAILED_MAX,
      DEFAULT_ADMIN_FAILED_AUTH_MAX,
      1,
      100
    ),
    windowSeconds: parsePositiveInt(
      env.RATE_LIMIT_ADMIN_FAILED_WINDOW_SEC,
      DEFAULT_ADMIN_FAILED_AUTH_WINDOW_SEC,
      30,
      86_400
    ),
  };
}

/**
 * Checks whether the client IP is currently locked out due to repeated failed
 * admin authentication attempts. Fails closed if distributed rate-limit storage
 * is required but unavailable.
 */
export async function isAdminAuthLockedOut(
  request: Request,
  options: SecurityGuardOptions = {}
): Promise<{ locked: false } | { locked: true; response: Response }> {
  const env = options.env ?? {};
  const fetchImpl = options.fetchImpl ?? fetch;
  const nowMs = options.nowMs ?? (() => Date.now());
  const devBypassAllowed = isLocalDevBypassAllowed(options, env);
  const { maxAttempts, windowSeconds } = resolveAdminFailedAuthPolicy(env);
  const windowMs = windowSeconds * 1000;
  const now = nowMs();

  const clientIp = extractTrustedClientIp(request, options.trustedIp);
  const clientIpHash = sha256Hex(clientIp).slice(0, 24);
  const key = `vf:rl:admin-auth-fail:${clientIpHash}`;

  const redisUrl = env.UPSTASH_REDIS_REST_URL?.trim() || '';
  const redisToken = env.UPSTASH_REDIS_REST_TOKEN?.trim() || '';

  if (!redisUrl || !redisToken) {
    if (devBypassAllowed && !redisUrl && !redisToken) {
      const cutoff = now - windowMs;
      const existing = (devSlidingWindowStore.get(key) ?? []).filter((ts) => ts > cutoff);
      if (existing.length >= maxAttempts) {
        const oldest = existing[0] ?? now;
        const retryAfter = Math.max(1, Math.ceil(Math.max(1000, oldest + windowMs - now) / 1000));
        return {
          locked: true,
          response: securityErrorResponse(
            429,
            'RATE_LIMIT_EXCEEDED',
            `Too many failed authentication attempts. Please wait ${retryAfter} seconds before trying again.`,
            { 'Retry-After': String(retryAfter) }
          ),
        };
      }
      return { locked: false };
    }

    return {
      locked: true,
      response: securityErrorResponse(
        503,
        'SECURITY_UNAVAILABLE',
        'Rate-limiting protection is not configured properly. Please try again later.'
      ),
    };
  }

  const upstash = await runUpstashCommand(
    redisUrl,
    redisToken,
    ['EVAL', LUA_CHECK_WINDOW_SCRIPT, '1', key, String(now), String(windowMs), String(maxAttempts)],
    fetchImpl,
    devBypassAllowed
  );

  if (!upstash.ok || !Array.isArray(upstash.result) || upstash.result.length < 3) {
    return {
      locked: true,
      response: securityErrorResponse(
        503,
        'SECURITY_UNAVAILABLE',
        'Security rate-limiting service is temporarily unavailable. Please try again shortly.'
      ),
    };
  }

  const allowed = Number(upstash.result[0]) === 1;
  if (!allowed) {
    const resetMs = Math.max(1000, Number(upstash.result[2]) || windowMs);
    const retryAfter = Math.max(1, Math.ceil(resetMs / 1000));
    return {
      locked: true,
      response: securityErrorResponse(
        429,
        'RATE_LIMIT_EXCEEDED',
        `Too many failed authentication attempts. Please wait ${retryAfter} seconds before trying again.`,
        { 'Retry-After': String(retryAfter) }
      ),
    };
  }

  return { locked: false };
}

/**
 * Records a failed admin authentication attempt against the client IP and
 * returns a 429 lockout response once the failed-attempt threshold is reached.
 */
export async function recordAdminAuthFailure(
  request: Request,
  options: SecurityGuardOptions = {}
): Promise<Response | null> {
  const env = options.env ?? {};
  const fetchImpl = options.fetchImpl ?? fetch;
  const nowMs = options.nowMs ?? (() => Date.now());
  const devBypassAllowed = isLocalDevBypassAllowed(options, env);
  const { maxAttempts, windowSeconds } = resolveAdminFailedAuthPolicy(env);
  const windowMs = windowSeconds * 1000;
  const now = nowMs();

  const clientIp = extractTrustedClientIp(request, options.trustedIp);
  const clientIpHash = sha256Hex(clientIp).slice(0, 24);
  const key = `vf:rl:admin-auth-fail:${clientIpHash}`;

  const redisUrl = env.UPSTASH_REDIS_REST_URL?.trim() || '';
  const redisToken = env.UPSTASH_REDIS_REST_TOKEN?.trim() || '';

  if (!redisUrl || !redisToken) {
    if (devBypassAllowed && !redisUrl && !redisToken) {
      const check = checkDevMemorySlidingWindow(key, maxAttempts, windowMs, now);
      if (!check.allowed) {
        return securityErrorResponse(
          429,
          'RATE_LIMIT_EXCEEDED',
          `Too many failed authentication attempts. Please wait ${check.retryAfterSeconds} seconds before trying again.`,
          { 'Retry-After': String(check.retryAfterSeconds) }
        );
      }
      return null;
    }

    return securityErrorResponse(
      503,
      'SECURITY_UNAVAILABLE',
      'Rate-limiting protection is not configured properly. Please try again later.'
    );
  }

  const memberId = `${now}-${randomUUID()}`;
  const upstash = await runUpstashCommand(
    redisUrl,
    redisToken,
    ['EVAL', LUA_SLIDING_WINDOW_SCRIPT, '1', key, String(now), String(windowMs), String(maxAttempts), memberId],
    fetchImpl,
    devBypassAllowed
  );

  if (!upstash.ok || !Array.isArray(upstash.result) || upstash.result.length < 3) {
    return securityErrorResponse(
      503,
      'SECURITY_UNAVAILABLE',
      'Security rate-limiting service is temporarily unavailable. Please try again shortly.'
    );
  }

  const allowed = Number(upstash.result[0]) === 1;
  if (!allowed) {
    const resetMs = Math.max(1000, Number(upstash.result[2]) || windowMs);
    const retryAfter = Math.max(1, Math.ceil(resetMs / 1000));
    return securityErrorResponse(
      429,
      'RATE_LIMIT_EXCEEDED',
      `Too many failed authentication attempts. Please wait ${retryAfter} seconds before trying again.`,
      { 'Retry-After': String(retryAfter) }
    );
  }

  return null;
}
