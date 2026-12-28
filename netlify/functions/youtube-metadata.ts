import { handleYouTubeMetadataRequest } from '../../server/youtubeMetadata.ts';
import { enforceSecurityGateway } from '../../server/securityGuard.ts';

declare const process: { env: Record<string, string | undefined> };

export default async function handler(
  request: Request,
  context?: { ip?: string }
): Promise<Response> {
  const gate = await enforceSecurityGateway(request, 'youtube-metadata', {
    env: process.env,
    trustedIp: context?.ip,
    allowDevBypass: false,
  });
  if (!gate.ok) {
    return gate.response;
  }

  return handleYouTubeMetadataRequest(gate.request, process.env.YOUTUBE_API_KEY);
}

export const config = {
  path: '/api/youtube-metadata',
};
