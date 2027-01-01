import { handleDiagnosticsRequest } from '../../server/googleIntegrations.ts';

declare const process: { env: Record<string, string | undefined> };

export default async function handler(request: Request): Promise<Response> {
  return handleDiagnosticsRequest(request, process.env);
}

export const config = {
  path: '/api/admin/diagnostics',
};
