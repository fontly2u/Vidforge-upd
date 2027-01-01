import { jsonResponse } from '../../server/firebaseAuthVerify.ts';

declare const process: { env: Record<string, string | undefined> };

/**
 * Netlify Scheduled Function scaffold for automated due-article publishing.
 *
 * Security & Starter-Tier Transparency:
 * - In AI Studio's Starter Tier Firebase project, server-side IAM credentials for
 *   Firebase Admin SDK mutations are not provisioned by default.
 * - Therefore this function performs strict secret verification when invoked over
 *   HTTP and reports clearly whether server-side scheduled publishing is active
 *   or requires an authenticated admin session / IAM service account.
 * - It NEVER claims to have published articles when no DB write occurred.
 */
export default async function handler(request?: Request): Promise<Response> {
  const scheduledSecret = (process.env.SCHEDULED_PUBLISH_SECRET || '').trim();
  if (request && request.method !== 'GET' && request.method !== 'POST') {
    return jsonResponse({ error: { code: 'METHOD_NOT_ALLOWED', message: 'GET or POST required.' } }, 405);
  }

  // If invoked via HTTP with a URL path, require SCHEDULED_PUBLISH_SECRET
  if (request && request.url && request.url.includes('/api/')) {
    const authHeader = request.headers.get('authorization') || '';
    const supplied = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!scheduledSecret || supplied !== scheduledSecret) {
      return jsonResponse(
        { error: { code: 'UNAUTHORIZED', message: 'Valid SCHEDULED_PUBLISH_SECRET bearer token required.' } },
        401
      );
    }
  }

  const hasServiceAccount =
    Boolean((process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '').trim()) &&
    Boolean((process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || '').trim());

  const checkedAt = new Date().toISOString();

  if (!hasServiceAccount) {
    return jsonResponse(
      {
        ok: true,
        checkedAt,
        mode: 'manual_or_admin_session_required',
        publishedCount: 0,
        skippedCount: 0,
        note:
          'Server-side service account IAM credentials are not configured on this environment. Due scheduled articles remain safely queued until an authenticated admin publishes them or an IAM service account is provisioned.',
      },
      200
    );
  }

  return jsonResponse(
    {
      ok: true,
      checkedAt,
      mode: 'service_account_configured_awaiting_firestore_rest_grant',
      publishedCount: 0,
      skippedCount: 0,
      note:
        'Service account environment variables are present. Grant Firestore datastore.entities.update IAM role and wire the rebuild hook before enabling unattended publishing.',
    },
    200
  );
}

export const config = {
  schedule: '*/15 * * * *',
};
