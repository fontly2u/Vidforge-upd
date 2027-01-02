import { handleFirebaseConfigRequest } from '../../server/firebaseConfigHandler.ts';

declare const process: { env: Record<string, string | undefined> };

export default async function handler(request: Request): Promise<Response> {
  return handleFirebaseConfigRequest(request, process.env);
}

export const config = {
  path: '/api/firebase-config',
};
