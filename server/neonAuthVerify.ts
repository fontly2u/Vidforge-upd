import { createRemoteJWKSet, jwtVerify } from 'jose';

export const DEFAULT_NEON_AUTH_URL =
  'https://ep-late-sea-bhm4rfmu.neonauth.c-10.eu-central-1.aws.neon.tech/neondb/auth';
export const AUTHORIZED_ADMIN_EMAIL = 'fontly2u@gmail.com';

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
 * Cryptographically verifies a Neon Managed Better Auth EdDSA JWT using the
 * project's JWKS endpoint and enforces strict server-side administrator
 * authorization (`email === 'fontly2u@gmail.com'` AND verified email === true).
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

  if (email !== AUTHORIZED_ADMIN_EMAIL.toLowerCase()) {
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
