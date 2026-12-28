import { handleYouTubeTranscriptRequest } from '../../server/youtubeTranscript.ts';

declare const process: { env: Record<string, string | undefined> };

export default async (request: Request): Promise<Response> => {
  return handleYouTubeTranscriptRequest(request, {
    supadataApiKey: process.env.SUPADATA_API_KEY,
  });
};

export const config = {
  path: '/api/youtube-transcript',
};
