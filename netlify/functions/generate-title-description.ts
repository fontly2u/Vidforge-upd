import { handleTitleDescriptionRequest } from '../../server/titleDescriptionGenerator.ts';
import { readRoutingPolicyFromEnv } from '../../server/modelRegistry.ts';

declare const process: { env: Record<string, string | undefined> };

export default async function handler(request: Request): Promise<Response> {
  return handleTitleDescriptionRequest(request, {
    geminiApiKey: process.env.GEMINI_API_KEY,
    groqApiKey: process.env.GROQ_API_KEY,
    routingPolicy: readRoutingPolicyFromEnv(process.env),
  });
}

export const config = {
  path: '/api/generate-title-description',
};
