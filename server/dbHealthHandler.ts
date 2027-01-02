import { jsonResponse, verifyAdminRequest } from './firebaseAuthVerify.ts';
import { testNeonConnection } from './neonDb.ts';

/**
 * Protected admin-only database connectivity check (`GET /api/admin/db-health`).
 * Uses existing Firebase Auth admin verification (no customer auth introduced).
 * Returns ONLY `{ connected: true }` (HTTP 200) or `{ connected: false }` (HTTP 503).
 * Never exposes DATABASE_URL, credentials, hostnames, or internal database errors.
 */
export async function handleDbHealthRequest(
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

  const result = await testNeonConnection(env);
  return jsonResponse({ connected: result.connected }, result.connected ? 200 : 503);
}
