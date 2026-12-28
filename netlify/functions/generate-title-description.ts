import { handleTitleDescriptionRequest } from '../../server/titleDescriptionGenerator.ts';
import { readRoutingPolicyFromEnv } from '../../server/modelRegistry.ts';
import { enforceSecurityGateway } from '../../server/securityGuard.ts';

declare const process: { env: Record<string, string | undefined> };

export default async function handler(
  request: Request,
  context?: { ip?: string }
): Promise<Response> {
  const gate = await enforceSecurityGateway(request, 'generate-title-description', {
    env: process.env,
    trustedIp: context?.ip,
    allowDevBypass: false,
  });
  if (!gate.ok) {
    return gate.response;
  }

  return handleTitleDescriptionRequest(gate.request, {
    geminiApiKey: process.env.GEMINI_API_KEY,
    groqApiKey: process.env.GROQ_API_KEY,
    routingPolicy: readRoutingPolicyFromEnv(process.env),
  });
}

export const config = {
  path: '/api/generate-title-description',
};
