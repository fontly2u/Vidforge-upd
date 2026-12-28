import { handleAiStatusRequest } from '../../server/aiStatus.ts';

declare const process: { env: Record<string, string | undefined> };

export default async function handler(request: Request): Promise<Response> {
  return handleAiStatusRequest(request, {
    adminToken: process.env.AI_ADMIN_TOKEN,
    geminiApiKey: process.env.GEMINI_API_KEY,
    groqApiKey: process.env.GROQ_API_KEY,
    env: process.env,
  });
}

export const config = {
  path: '/api/admin/ai-status',
};
