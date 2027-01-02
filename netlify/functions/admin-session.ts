import { handleAdminSessionRequest } from '../../server/adminSessionHandler.ts';

declare const process: { env: Record<string, string | undefined> };

export default async function handler(request: Request): Promise<Response> {
  return handleAdminSessionRequest(request, process.env);
}

export const config = {
  path: '/api/admin/session',
};
