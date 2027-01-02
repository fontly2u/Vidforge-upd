import { neon, type NeonQueryFunction } from '@neondatabase/serverless';

const DB_QUERY_TIMEOUT_MS = 8_000;

export interface NeonConnectionTestResult {
  connected: boolean;
}

function readValidDatabaseUrl(env: Record<string, string | undefined>): string | null {
  const raw = (env.DATABASE_URL || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
      return null;
    }
    if (!parsed.hostname) return null;
    return raw;
  } catch {
    return null;
  }
}

/**
 * Creates a serverless Neon PostgreSQL query client using DATABASE_URL strictly on the server.
 * Never logs, prints, or returns the connection string or underlying connection details.
 */
export function createNeonClient(
  env: Record<string, string | undefined>
): NeonQueryFunction<false, false> | null {
  const databaseUrl = readValidDatabaseUrl(env);
  if (!databaseUrl) return null;
  return neon(databaseUrl, {
    fetchOptions: {
      signal: AbortSignal.timeout(DB_QUERY_TIMEOUT_MS),
    },
  });
}

/**
 * Runs a minimal read-only connectivity check (`SELECT 1 AS ok`).
 * Returns only whether the connection succeeded or failed, with zero credential
 * or internal error leakage.
 */
export async function testNeonConnection(
  env: Record<string, string | undefined>
): Promise<NeonConnectionTestResult> {
  const sql = createNeonClient(env);
  if (!sql) {
    return { connected: false };
  }
  try {
    const rows = await sql`SELECT 1 AS ok`;
    const first = Array.isArray(rows) ? (rows[0] as { ok?: unknown } | undefined) : undefined;
    return { connected: Number(first?.ok) === 1 };
  } catch {
    // Intentionally swallow internal error details so hostnames, credentials, or driver messages never leak.
    return { connected: false };
  }
}
