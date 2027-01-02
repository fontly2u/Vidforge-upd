import { createAuthClient } from '@neon/auth';
import { BetterAuthReactAdapter } from '@neon/auth/react/adapters';

// Public Neon Managed Better Auth endpoint URL (NOT a secret or DATABASE_URL).
// Can be overridden via VITE_NEON_AUTH_URL at build time.
const DEFAULT_NEON_AUTH_URL =
  'https://ep-late-sea-bhm4rfmu.neonauth.c-10.eu-central-1.aws.neon.tech/neondb/auth';

export const NEON_AUTH_URL: string = (
  import.meta.env.VITE_NEON_AUTH_URL || DEFAULT_NEON_AUTH_URL
)
  .trim()
  .replace(/\/+$/, '');

export const neonAuthClient = createAuthClient(NEON_AUTH_URL, {
  adapter: BetterAuthReactAdapter(),
});

/**
 * Fetches a short-lived EdDSA JWT from Neon Managed Better Auth for
 * `Authorization: Bearer <token>` calls to server-side Netlify Functions.
 * Never persists raw JWTs in localStorage or sessionStorage.
 */
export async function getNeonJwtToken(): Promise<string | null> {
  try {
    const tokenResult = await neonAuthClient.token();
    const token = (tokenResult as { data?: { token?: string | null } } | null)?.data?.token;
    if (typeof token === 'string' && token.split('.').length === 3) {
      return token;
    }
  } catch {
    // Fall back to reading set-auth-jwt from getSession response header below.
  }

  try {
    let headerJwt: string | null = null;
    await neonAuthClient.getSession({
      fetchOptions: {
        onSuccess: (ctx: { response: Response }) => {
          const raw = ctx.response.headers.get('set-auth-jwt');
          if (raw && raw.split('.').length === 3) {
            headerJwt = raw;
          }
        },
      },
    });
    return headerJwt;
  } catch {
    return null;
  }
}
