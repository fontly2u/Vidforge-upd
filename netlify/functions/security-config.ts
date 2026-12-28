import { SENSITIVE_JSON_HEADERS } from '../../server/httpHeaders.ts';
import { buildPublicSecurityConfig, enforceSecurityGateway } from '../../server/securityGuard.ts';

declare const process: { env: Record<string, string | undefined> };

export default async function handler(
  request: Request,
  context?: { ip?: string }
): Promise<Response> {
  const gate = await enforceSecurityGateway(request, 'security-config', {
    env: process.env,
    trustedIp: context?.ip,
    allowDevBypass: false,
  });
  if (!gate.ok) {
    return gate.response;
  }

  return new Response(JSON.stringify(buildPublicSecurityConfig(process.env)), {
    status: 200,
    headers: {
      ...SENSITIVE_JSON_HEADERS,
    },
  });
}

export const config = {
  path: '/api/security-config',
};
