import { handleSummarizeTranscriptRequest } from '../../server/transcriptSummarizer.ts';
import { readRoutingPolicyFromEnv } from '../../server/modelRegistry.ts';
import { enforceSecurityGateway } from '../../server/securityGuard.ts';

declare const process: { env: Record<string, string | undefined> };

export default async function handler(
  request: Request,
  context?: { ip?: string }
): Promise<Response> {
  const gate = await enforceSecurityGateway(request, 'summarize-transcript', {
    env: process.env,
    trustedIp: context?.ip,
    allowDevBypass: false,
  });
  if (!gate.ok) {
    return gate.response;
  }

  return handleSummarizeTranscriptRequest(gate.request, {
    geminiApiKey: process.env.GEMINI_API_KEY,
    groqApiKey: process.env.GROQ_API_KEY,
    routingPolicy: readRoutingPolicyFromEnv(process.env),
    env: process.env,
  });
}

export const config = {
  path: '/api/summarize-transcript',
};
