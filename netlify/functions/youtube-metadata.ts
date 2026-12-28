import { handleYouTubeMetadataRequest } from '../../server/youtubeMetadata.ts';

declare const process: { env: Record<string, string | undefined> };

export default async function handler(request: Request): Promise<Response> {
  return handleYouTubeMetadataRequest(request, process.env.YOUTUBE_API_KEY);
}

export const config = {
  path: '/api/youtube-metadata',
};
