/**
 * Netlify Function: /api/transcript
 *
 * Hardened YouTube video transcription endpoint.
 * Secrets are read strictly from process.env (never from .env.local in production).
 */
import { enforceSecurityGateway } from '../../server/securityGuard.ts';
import {
  createGeminiTranscriptStream,
  formatNeutralTranscriptError,
  handleTranscriptRequest,
  validateYouTubeVideoUrl,
} from '../../server/transcriptService.ts';

export const config = {
  path: '/api/transcript',
};

export {
  createGeminiTranscriptStream,
  formatNeutralTranscriptError,
  validateYouTubeVideoUrl,
};

export default async function handler(request, context) {
  const gate = await enforceSecurityGateway(request, 'transcript', {
    env: process.env,
    trustedIp: context?.ip,
    allowDevBypass: false,
  });
  if (!gate.ok) {
    return gate.response;
  }

  return handleTranscriptRequest(gate.request, {
    geminiApiKey: process.env.GEMINI_API_KEY,
    youtubeApiKey: process.env.YOUTUBE_API_KEY,
    env: process.env,
  });
}
