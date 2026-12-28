import { randomUUID } from 'node:crypto';

export function createCorrelationId(): string {
  try {
    return randomUUID().slice(0, 8);
  } catch {
    return Math.random().toString(16).slice(2, 10).padEnd(8, '0');
  }
}

/**
 * Redacts potential secrets, tokens, query keys, and control characters from
 * server-side diagnostic messages before recording or logging.
 * Never returns raw user transcripts, prompt payloads, or credentials.
 */
export function sanitizeDiagnosticMessage(input: unknown, maxLen = 160): string {
  const raw =
    input instanceof Error
      ? `${input.name}: ${input.message}`
      : typeof input === 'string'
        ? input
        : String(input ?? 'Unknown error');

  const redacted = raw
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/\bAIza[A-Za-z0-9_-]{12,}/g, '[REDACTED_KEY]')
    .replace(/\bgsk_[A-Za-z0-9_-]{12,}/g, '[REDACTED_KEY]')
    .replace(/\bsk-[A-Za-z0-9_-]{16,}/g, '[REDACTED_KEY]')
    .replace(/([?&](?:key|token|secret|api_key|apikey)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/\bauthorization\s*[:=]\s*(?:(?:Basic|Bearer|Digest|Token)\s+)?[^\s,;]+/gi, '[REDACTED_CREDENTIAL]')
    .replace(/\b(?:x-goog-api-key|x-turnstile-token|secret|token|password|api[-_]?key)\s*[:=]\s*[^\s,;]+/gi, '[REDACTED_CREDENTIAL]')
    .replace(/\s+/g, ' ')
    .trim();

  if (!redacted) return 'Internal error';
  return redacted.length > maxLen ? `${redacted.slice(0, maxLen - 3)}...` : redacted;
}

export function logSafeDiagnostic(
  level: 'warn' | 'error',
  scope: string,
  message: string,
  context?: { correlationId?: string; status?: number; code?: string }
): void {
  const cid = context?.correlationId || createCorrelationId();
  const safeScope = scope.replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 40) || 'server';
  const safeMsg = sanitizeDiagnosticMessage(message, 160);
  const parts = [`[${safeScope}]`, `cid=${cid}`];
  if (context?.code) parts.push(`code=${String(context.code).replace(/[^A-Z0-9_]/g, '')}`);
  if (typeof context?.status === 'number') parts.push(`status=${context.status}`);
  parts.push(safeMsg);

  const line = parts.join(' ');
  if (level === 'error') {
    console.error(line);
  } else {
    console.warn(line);
  }
}
