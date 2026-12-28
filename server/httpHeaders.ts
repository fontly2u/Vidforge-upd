export const BASE_API_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'X-Robots-Tag': 'noindex, nofollow',
};

export const SENSITIVE_JSON_HEADERS: Readonly<Record<string, string>> = {
  ...BASE_API_SECURITY_HEADERS,
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

export function buildApiHeaders(
  overrides?: Record<string, string>
): Record<string, string> {
  return {
    ...SENSITIVE_JSON_HEADERS,
    ...overrides,
  };
}
