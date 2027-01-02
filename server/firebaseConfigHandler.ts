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

declare const process: { env: Record<string, string | undefined> };

const bundledLocalConfig = (localAppletConfig || {}) as Partial<PublicFirebaseClientConfig>;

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
 * Serves ONLY non-secret public Firebase Web SDK configuration at runtime from
 * firebase-applet-config.json (with optional server-side FIREBASE_* env overrides).
 * FIREBASE_DATABASE_ID is NOT required as a server-side environment variable.
 *
 * Never includes private keys, tokens, or server-only credentials.
 */
export async function handleFirebaseConfigRequest(
  request: Request,
  env: Record<string, string | undefined> = process.env
): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse({ error: { code: 'METHOD_NOT_ALLOWED', message: 'GET required.' } }, 405);
  }

  const config: PublicFirebaseClientConfig = {
    projectId: (env.FIREBASE_PROJECT_ID || bundledLocalConfig.projectId || '').trim(),
    appId: (env.FIREBASE_APP_ID || bundledLocalConfig.appId || '').trim(),
    apiKey: (env.FIREBASE_API_KEY || bundledLocalConfig.apiKey || '').trim(),
    authDomain: (env.FIREBASE_AUTH_DOMAIN || bundledLocalConfig.authDomain || '').trim(),
    firestoreDatabaseId: (env.FIREBASE_DATABASE_ID || bundledLocalConfig.firestoreDatabaseId || '').trim(),
    storageBucket: (env.FIREBASE_STORAGE_BUCKET || bundledLocalConfig.storageBucket || '').trim(),
    messagingSenderId: (env.FIREBASE_MESSAGING_SENDER_ID || bundledLocalConfig.messagingSenderId || '').trim(),
    oAuthClientId: (env.FIREBASE_OAUTH_CLIENT_ID || bundledLocalConfig.oAuthClientId || '').trim(),
  };

  if (!config.projectId || !config.apiKey || !config.firestoreDatabaseId || !config.appId) {
    return jsonResponse(
      {
        error: {
          code: 'FIREBASE_CONFIG_MISSING',
          message:
            'Public Firebase browser configuration is missing or incomplete. Restore firebase-applet-config.json or provide FIREBASE_* overrides.',
        },
      },
      503
    );
  }

  return jsonResponse(config, 200, 'public, max-age=300');
}

