import { jsonResponse, verifyAdminRequest } from './firebaseAuthVerify.ts';

/**
 * Server-authoritative admin session check (`GET /api/admin/session`).
 * Verifies the caller's Bearer JWT against Neon Auth JWKS (or Firebase fallback)
 * and server-side `process.env.ADMIN_EMAILS`, returning only authorization status
 * without ever exposing the allowlist.
 */
export async function handleAdminSessionRequest(
  request: Request,
  env: Record<string, string | undefined>
): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse({ error: { code: 'METHOD_NOT_ALLOWED', message: 'GET required.' } }, 405);
  }

  const authCheck = await verifyAdminRequest(request.headers.get('authorization'), env);
  if (!authCheck.ok) {
    return jsonResponse(
      { error: { code: authCheck.code, message: authCheck.message } },
      authCheck.status
    );
  }

  return jsonResponse(
    {
      authorized: true,
      role: 'owner',
      provider: authCheck.user.provider,
      emailVerified: true,
    },
    200
  );
}
