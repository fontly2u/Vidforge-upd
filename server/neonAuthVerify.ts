import { createRemoteJWKSet, jwtVerify } from 'jose';

export const DEFAULT_NEON_AUTH_URL =
  'https://ep-late-sea-bhm4rfmu.neonauth.c-10.eu-central-1.aws.neon.tech/neondb/auth';

export interface VerifiedAdminUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  provider: 'neon' | 'firebase';
}

export interface AdminAuthResult {
  ok: true;
  user: VerifiedAdminUser;
}

export interface AdminAuthError {
  ok: false;
  status: number;
  code: string;
  message: string;
}

type RemoteJwks = ReturnType<typeof createRemoteJWKSet>;
const jwksCache = new Map<string, RemoteJwks>();

function resolveNeonAuthBaseUrl(env: Record<string, string | undefined>): string {
  const configured = (env.NEON_AUTH_URL || env.NEON_AUTH_BASE_URL || DEFAULT_NEON_AUTH_URL).trim();
  return configured.replace(/\/+$/, '');
}

function getJwksClient(jwksUrl: string): RemoteJwks {
  const cached = jwksCache.get(jwksUrl);
  if (cached) return cached;
  const created = createRemoteJWKSet(new URL(jwksUrl));
  jwksCache.set(jwksUrl, created);
  return created;
}

/**
 * Parses the server-only `ADMIN_EMAILS` runtime environment variable into a
 * normalized allowlist. Fails closed (empty set) when unset or blank.
 */
export function getAllowedAdminEmails(env: Record<string, string | undefined>): Set<string> {
  const allowed = new Set<string>();
  const raw = (env.ADMIN_EMAILS || '').trim();
  if (!raw) return allowed;
  for (const part of raw.split(',')) {
    const clean = part.trim().toLowerCase();
    if (clean && clean.includes('@') && !/\s/.test(clean)) {
      allowed.add(clean);
    }
  }
  return allowed;
}

/**
 * Checks whether a verified email address is explicitly allowed by the
 * server-side `ADMIN_EMAILS` environment variable. Never trusts client input.
 */
export function isAuthorizedAdminEmail(
  email: string,
  env: Record<string, string | undefined>
): boolean {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  const allowed = getAllowedAdminEmails(env);
  if (allowed.size === 0) return false;
  return allowed.has(normalized);
}

/**
 * Cryptographically verifies a Neon Managed Better Auth EdDSA JWT using the
 * project's JWKS endpoint and enforces strict server-side administrator
 * authorization against `process.env.ADMIN_EMAILS` plus verified email === true.
 *
 * Accepts an optional `jwksOverride` solely for isolated unit tests.
 */
export async function verifyNeonAdminToken(
  token: string,
  env: Record<string, string | undefined>,
  jwksOverride?: Parameters<typeof jwtVerify>[1]
): Promise<AdminAuthResult | AdminAuthError> {
  const baseUrl = resolveNeonAuthBaseUrl(env);
  let expectedOrigin: string;
  try {
    expectedOrigin = new URL(baseUrl).origin;
  } catch {
    return {
      ok: false,
      status: 503,
      code: 'AUTH_CONFIG_INVALID',
      message: 'Authentication service URL is misconfigured.',
    };
  }

  const jwksUrl = (env.NEON_AUTH_JWKS_URL || `${baseUrl}/.well-known/jwks.json`).trim();
  const keySet = jwksOverride ?? getJwksClient(jwksUrl);

  let payload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(token, keySet, {
      algorithms: ['EdDSA'],
      issuer: expectedOrigin,
    });
    payload = verified.payload as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_TOKEN',
      message: 'Invalid or expired Neon Auth session token.',
    };
  }

  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  if (!sub) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_SUBJECT',
      message: 'Token is missing a valid user subject.',
    };
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const rawEmailVerified = payload.email_verified ?? payload.emailVerified;

  if (!email || rawEmailVerified !== true) {
    return {
      ok: false,
      status: 403,
      code: 'EMAIL_NOT_VERIFIED',
      message: 'A verified Google email address is required for administrator access.',
    };
  }

  const allowed = getAllowedAdminEmails(env);
  if (allowed.size === 0) {
    return {
      ok: false,
      status: 503,
      code: 'ADMIN_ALLOWLIST_MISSING',
      message: 'Server administrator allowlist is not configured.',
    };
  }

  if (!allowed.has(email)) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      message: 'This account is not authorized to perform VidForge administrative actions.',
    };
  }

  return {
    ok: true,
    user: {
      uid: sub,
      email,
      emailVerified: true,
      provider: 'neon',
    },
  };
}
