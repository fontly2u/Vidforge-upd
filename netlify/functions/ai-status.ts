import { handleAiStatusRequest } from '../../server/aiStatus.ts';
import { enforceSecurityGateway } from '../../server/securityGuard.ts';

declare const process: { env: Record<string, string | undefined> };

export default async function handler(
  request: Request,
  context?: { ip?: string }
): Promise<Response> {
  const gate = await enforceSecurityGateway(request, 'admin-ai-status', {
    env: process.env,
    trustedIp: context?.ip,
    allowDevBypass: false,
  });
  if (!gate.ok) {
    return gate.response;
  }

  return handleAiStatusRequest(gate.request, {
    adminToken: process.env.AI_ADMIN_TOKEN,
    geminiApiKey: process.env.GEMINI_API_KEY,
    groqApiKey: process.env.GROQ_API_KEY,
    env: process.env,
    trustedIp: context?.ip,
    allowDevBypass: false,
  });
}

export const config = {
  path: '/api/admin/ai-status',
};
