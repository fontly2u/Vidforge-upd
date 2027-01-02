import crypto from 'node:crypto';
import firebaseAppletConfig from '../firebase-applet-config.json' with { type: 'json' };
import {
  type AdminAuthError,
  type AdminAuthResult,
  type VerifiedAdminUser,
  getAllowedAdminEmails,
  verifyNeonAdminToken,
} from './neonAuthVerify.ts';

export type { AdminAuthError, AdminAuthResult, VerifiedAdminUser };

const FIREBASE_PROJECT_ID = firebaseAppletConfig.projectId.trim();
const CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let certCache: CertCache | null = null;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && now < certCache.expiresAtMs) {
    return certCache.certs;
  }
  const res = await fetch(CERTS_URL);
  if (!res.ok) {
    throw new Error(`Unable to fetch Firebase public signing certificates (${res.status}).`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const cc = res.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const ttlSec = maxAgeMatch ? Math.min(3600, Math.max(300, Number(maxAgeMatch[1]))) : 1800;
  certCache = { certs, expiresAtMs: now + ttlSec * 1000 };
  return certs;
}

function base64UrlDecode(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

/**
 * Verifies an administrative Bearer JWT and enforces exact verified administrator
 * access strictly against server-side `process.env.ADMIN_EMAILS`.
 *
 * - `EdDSA` tokens are verified exclusively against Neon Managed Better Auth JWKS.
 * - `RS256` tokens are verified exclusively against Firebase Google x509 certificates
 *   (temporary fallback while transitioning from Firebase to Neon Auth).
 * - Any other algorithm is rejected immediately with no cross-provider fallback.
 */
export async function verifyAdminRequest(
  authHeader: string | null | undefined,
  env: Record<string, string | undefined>
): Promise<AdminAuthResult | AdminAuthError> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHORIZED',
      message: 'Missing Authorization Bearer token.',
    };
  }

  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_TOKEN',
      message: 'Malformed authentication token.',
    };
  }

  let header: { alg?: string; kid?: string };
  try {
    header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8'));
  } catch {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_TOKEN',
      message: 'Unable to parse authentication token header.',
    };
  }

  if (header.alg === 'EdDSA') {
    return verifyNeonAdminToken(token, env);
  }

  if (header.alg !== 'RS256' || !header.kid) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_TOKEN',
      message: 'Unsupported token algorithm or missing key identifier.',
    };
  }

  let payload: {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };

  try {
    payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8'));
  } catch {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_TOKEN',
      message: 'Unable to parse Firebase ID token.',
    };
  }

  const projectId = FIREBASE_PROJECT_ID;
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    return { ok: false, status: 401, code: 'INVALID_ISSUER', message: 'Invalid token issuer.' };
  }
  if (payload.aud !== projectId) {
    return { ok: false, status: 401, code: 'INVALID_AUDIENCE', message: 'Invalid token audience.' };
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    return { ok: false, status: 401, code: 'INVALID_SUBJECT', message: 'Invalid token subject.' };
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    return { ok: false, status: 401, code: 'TOKEN_EXPIRED', message: 'Session token has expired.' };
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    return { ok: false, status: 401, code: 'INVALID_IAT', message: 'Token issued-at time is invalid.' };
  }

  try {
    const certs = await getGooglePublicCerts();
    const cert = certs[header.kid];
    if (!cert) {
      return { ok: false, status: 401, code: 'UNKNOWN_KEY', message: 'Signing certificate not found.' };
    }
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const sigOk = verifier.verify(cert, base64UrlDecode(parts[2]));
    if (!sigOk) {
      return { ok: false, status: 401, code: 'INVALID_SIGNATURE', message: 'Token signature verification failed.' };
    }
  } catch (err) {
    return {
      ok: false,
      status: 503,
      code: 'AUTH_VERIFY_UNAVAILABLE',
      message: err instanceof Error ? err.message : 'Unable to verify authentication token.',
    };
  }

  const email = (payload.email || '').trim().toLowerCase();
  if (payload.email_verified !== true || !email) {
    return {
      ok: false,
      status: 403,
      code: 'EMAIL_NOT_VERIFIED',
      message: 'Verified Google email is required for administrator access.',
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
      uid: payload.sub,
      email,
      emailVerified: true,
      provider: 'firebase',
    },
  };
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
