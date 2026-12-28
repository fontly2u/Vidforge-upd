/**
 * Normalizes any server-returned error text so internal AI provider names,
 * model identifiers, or routing terms are never exposed in the UI.
 */
export function sanitizeUserFacingError(message: string): string {
  return message
    .replace(/\bGemini\s+API\b/gi, 'Service')
    .replace(/\bwith\s+Gemini\b/gi, '')
    .replace(/\b(?:Google\s+)?Gemini(?:\s+\d+(?:\.\d+)?)?(?:\s+Flash(?:\s+Lite)?)?\b/gi, 'the service')
    .replace(/\bGroq(?:\s+Fallback)?\b/gi, 'the service')
    .replace(/^(?:The\s+)?AI\s+provider\b/i, 'The service')
    .replace(/\b(?:the\s+)?AI\s+provider\b/gi, 'the service')
    .replace(/\btranscript\s+provider\b/gi, 'transcript service')
    .replace(/\bfallback\s+provider\b/gi, 'service')
    .replace(/\bacross\s+available\s+models\b/gi, '')
    .replace(/\bAvailable\s+AI\s+models\b/gi, 'The service')
    .replace(/\bRequested\s+AI\s+model\b/gi, 'The requested service')
    .replace(/\bSelected\s+model\b/gi, 'The service')
    .replace(/\bAI\s+request\b/gi, 'request')
    .replace(/^the service\b/i, 'The service')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,!?])/g, '$1')
    .trim();
}
