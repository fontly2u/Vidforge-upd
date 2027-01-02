import { handleDbHealthRequest } from '../../server/dbHealthHandler.ts';

declare const process: { env: Record<string, string | undefined> };

export default async function handler(request: Request): Promise<Response> {
  return handleDbHealthRequest(request, process.env);
}

export const config = {
  path: '/api/admin/db-health',
};
