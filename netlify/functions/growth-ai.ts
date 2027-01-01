import { handleGrowthAiRequest } from '../../server/contentGrowthAi.ts';

declare const process: { env: Record<string, string | undefined> };

export default async function handler(request: Request): Promise<Response> {
  return handleGrowthAiRequest(request, process.env);
}

export const config = {
  path: '/api/admin/growth-ai',
};
