import localAppletConfig from '../firebase-applet-config.json' with { type: 'json' };

export interface PublicFirebaseClientConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
  oAuthClientId: string;
}

const bundledPublicConfig = (localAppletConfig || {}) as Partial<PublicFirebaseClientConfig>;

function jsonResponse(body: unknown, status = 200, cacheControl = 'no-store'): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/**
 * Serves ONLY non-secret public Firebase Web SDK configuration directly from
 * firebase-applet-config.json (single source of truth).
 *
 * No FIREBASE_* Netlify environment variables are required or read here,
 * eliminating duplication that triggers Netlify secrets scanning.
 * Never includes private keys, tokens, or server-only credentials.
 */
export async function handleFirebaseConfigRequest(
  request: Request,
  _env?: Record<string, string | undefined>
): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse({ error: { code: 'METHOD_NOT_ALLOWED', message: 'GET required.' } }, 405);
  }

  const config: PublicFirebaseClientConfig = {
    projectId: (bundledPublicConfig.projectId || '').trim(),
    appId: (bundledPublicConfig.appId || '').trim(),
    apiKey: (bundledPublicConfig.apiKey || '').trim(),
    authDomain: (bundledPublicConfig.authDomain || '').trim(),
    firestoreDatabaseId: (bundledPublicConfig.firestoreDatabaseId || '').trim(),
    storageBucket: (bundledPublicConfig.storageBucket || '').trim(),
    messagingSenderId: (bundledPublicConfig.messagingSenderId || '').trim(),
    oAuthClientId: (bundledPublicConfig.oAuthClientId || '').trim(),
  };

  if (!config.projectId || !config.apiKey || !config.firestoreDatabaseId || !config.appId) {
    return jsonResponse(
      {
        error: {
          code: 'FIREBASE_CONFIG_MISSING',
          message: 'Public Firebase browser configuration in firebase-applet-config.json is incomplete.',
        },
      },
      503
    );
  }

  return jsonResponse(config, 200, 'public, max-age=300');
}
