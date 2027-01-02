import type { Plugin } from 'vite';
import { loadEnv } from 'vite';
import { handleYouTubeMetadataRequest } from './youtubeMetadata.ts';
import {
  handleYouTubeTranscriptRequest,
  MAX_TRANSCRIPT_REQUEST_BYTES,
} from './youtubeTranscript.ts';
import { handleTitleDescriptionRequest } from './titleDescriptionGenerator.ts';
import {
  handleSummarizeTranscriptRequest,
  MAX_SUMMARIZE_BODY_BYTES,
} from './transcriptSummarizer.ts';
import {
  handleGenerateTagsRequest,
  MAX_TAGS_BODY_BYTES,
} from './tagGenerator.ts';
import { handleAiStatusRequest } from './aiStatus.ts';
import { handleGrowthAiRequest } from './contentGrowthAi.ts';
import { handleIntegrationsRequest, handleDiagnosticsRequest } from './googleIntegrations.ts';
import { handleFirebaseConfigRequest } from './firebaseConfigHandler.ts';
import { handleDbHealthRequest } from './dbHealthHandler.ts';
import { handleAdminSessionRequest } from './adminSessionHandler.ts';
import { readRoutingPolicyFromEnv } from './modelRegistry.ts';
import {
  validateYouTubeVideoUrl,
  createGeminiTranscriptStream,
  formatGeminiErrorMessage,
} from '../netlify/functions/transcript.mjs';

declare const process: { env: Record<string, string | undefined>; cwd: () => string };

const MAX_DEV_BODY_BYTES = 16_384;

function readNodeRequestBody(
  req: {
    on: (event: string, listener: (...args: unknown[]) => void) => void;
    destroy: () => void;
  },
  maxBytes: number
): Promise<{ ok: true; text: string } | { ok: false; tooLarge: boolean }> {
  return new Promise((resolve) => {
    let totalBytes = 0;
    const chunks: Uint8Array[] = [];
    let settled = false;

    const finish = (result: { ok: true; text: string } | { ok: false; tooLarge: boolean }) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    req.on('data', (chunk: unknown) => {
      if (settled) return;
      const bytes =
        chunk instanceof Uint8Array
          ? chunk
          : typeof chunk === 'string'
            ? new TextEncoder().encode(chunk)
            : new Uint8Array();
      totalBytes += bytes.byteLength;
      if (totalBytes > maxBytes) {
        chunks.length = 0;
        finish({ ok: false, tooLarge: true });
        return;
      }
      chunks.push(bytes);
    });

    req.on('end', () => {
      const merged = new Uint8Array(totalBytes);
      let offset = 0;
      for (const part of chunks) {
        merged.set(part, offset);
        offset += part.byteLength;
      }
      finish({ ok: true, text: new TextDecoder().decode(merged) });
    });

    req.on('error', () => {
      finish({ ok: false, tooLarge: false });
    });
  });
}

function sendJsonError(
  res: {
    statusCode: number;
    setHeader: (key: string, value: string) => void;
    end: (body: string) => void;
  },
  status: number,
  code: string,
  message: string
) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify({ error: { code, message } }));
}

/**
 * Dev-only Vite middleware plugin so /api/youtube-metadata and
 * /api/generate-title-description work locally during `npm run dev`
 * without adding Express or extra packages.
 * Reads API keys strictly server-side (never exposed via VITE_*).
 */
export function youtubeApiDevPlugin(): Plugin {
  return {
    name: 'vidforge-youtube-api-dev',
    apply: 'serve',
    configureServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), '');

      server.middlewares.use('/api/youtube-metadata', async (req, res) => {
        try {
          const host = req.headers.host || 'localhost:3000';
          const requestUrl = `http://${host}/api/youtube-metadata${req.url || ''}`;
          const webReq = new Request(requestUrl, {
            method: req.method || 'GET',
          });

          const apiKey = process.env.YOUTUBE_API_KEY || env.YOUTUBE_API_KEY;
          const webRes = await handleYouTubeMetadataRequest(webReq, apiKey);

          res.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          const body = await webRes.text();
          res.end(body);
        } catch {
          sendJsonError(
            res,
            500,
            'UPSTREAM_ERROR',
            'Unexpected server error while processing the request.'
          );
        }
      });

      server.middlewares.use('/api/transcript', async (req, res) => {
        try {
          if (req.method === 'OPTIONS') {
            res.statusCode = 204;
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
            res.end();
            return;
          }

          if (req.method !== 'POST') {
            sendJsonError(res, 405, 'METHOD_NOT_ALLOWED', 'POST method required.');
            return;
          }

          const read = await readNodeRequestBody(req, MAX_TRANSCRIPT_REQUEST_BYTES);
          if (!read.ok) {
            if (read.tooLarge) {
              sendJsonError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
            } else {
              sendJsonError(res, 400, 'INVALID_INPUT', 'Unable to read request body.');
            }
            return;
          }

          let body: { url?: string } = {};
          try {
            body = JSON.parse(read.text);
          } catch {
            sendJsonError(res, 400, 'INVALID_JSON', 'Request body must be valid JSON.');
            return;
          }

          const validation = validateYouTubeVideoUrl(body.url);
          if (!validation.ok) {
            sendJsonError(res, 400, 'INVALID_URL', validation.error);
            return;
          }

          let apiKey =
            process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
              ? process.env.GEMINI_API_KEY
              : '';

          if (!apiKey) {
            try {
              const fs = await import('node:fs');
              if (fs.existsSync('.env.local')) {
                const envContent = fs.readFileSync('.env.local', 'utf8');
                const match = envContent.match(/^GEMINI_API_KEY=(.+)$/m);
                if (match && match[1]?.trim()) {
                  apiKey = match[1].trim();
                }
              }
            } catch {
              // Ignore file read error
            }
          }

          if (!apiKey) {
            apiKey = process.env.GEMINI_API_KEY || '';
          }
          if (!apiKey || !apiKey.trim()) {
            sendJsonError(
              res,
              500,
              'MISSING_API_KEY',
              'GEMINI_API_KEY is not configured on the server.'
            );
            return;
          }

          let responseStream;
          try {
            responseStream = await createGeminiTranscriptStream(
              validation.canonicalUrl,
              apiKey
            );
          } catch (err: unknown) {
            const message = formatGeminiErrorMessage(err);
            const status =
              err && typeof err === 'object' && ('status' in err || 'message' in err)
                ? String((err as { message?: string }).message || '').includes('403') ||
                  (err as { status?: number }).status === 403
                  ? 403
                  : 502
                : 502;
            sendJsonError(res, status, 'TRANSCRIPTION_FAILED', message);
            return;
          }

          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('X-Content-Type-Options', 'nosniff');

          let aborted = false;
          req.on('close', () => {
            aborted = true;
          });

          try {
            for await (const chunk of responseStream) {
              if (aborted) break;
              if (chunk.text) {
                res.write(chunk.text);
              }
            }
            res.end();
          } catch (streamErr: unknown) {
            if (!aborted) {
              res.write(`\n[ERROR: ${formatGeminiErrorMessage(streamErr)}]`);
              res.end();
            }
          }
        } catch {
          sendJsonError(
            res,
            500,
            'SERVER_ERROR',
            'Unexpected server error while processing the transcript request.'
          );
        }
      });

      server.middlewares.use('/api/youtube-transcript', async (req, res) => {
        try {
          const method = req.method || 'GET';
          const host = req.headers.host || 'localhost:3000';
          const requestUrl = `http://${host}/api/youtube-transcript${req.url || ''}`;

          let bodyText: string | undefined;
          if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
            const read = await readNodeRequestBody(req, MAX_TRANSCRIPT_REQUEST_BYTES);
            if (!read.ok) {
              if (read.tooLarge) {
                sendJsonError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
              } else {
                sendJsonError(res, 400, 'INVALID_INPUT', 'Unable to read request body.');
              }
              return;
            }
            bodyText = read.text;
          }

          const webReq = new Request(requestUrl, {
            method,
            headers: {
              'Content-Type':
                typeof req.headers['content-type'] === 'string'
                  ? req.headers['content-type']
                  : 'application/json',
            },
            body: bodyText,
          });

          const mergedEnv = { ...env, ...process.env };
          const webRes = await handleYouTubeTranscriptRequest(webReq, {
            supadataApiKey: mergedEnv.SUPADATA_API_KEY,
          });

          res.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          res.end(await webRes.text());
        } catch {
          sendJsonError(
            res,
            500,
            'PROVIDER_ERROR',
            'Unexpected server error while retrieving transcript.'
          );
        }
      });

      server.middlewares.use('/api/generate-title-description', async (req, res) => {
        try {
          const method = req.method || 'GET';
          const host = req.headers.host || 'localhost:3000';
          const requestUrl = `http://${host}/api/generate-title-description${req.url || ''}`;

          let bodyText: string | undefined;
          if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
            const read = await readNodeRequestBody(req, MAX_DEV_BODY_BYTES);
            if (!read.ok) {
              if (read.tooLarge) {
                sendJsonError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
              } else {
                sendJsonError(res, 400, 'INVALID_INPUT', 'Unable to read request body.');
              }
              return;
            }
            bodyText = read.text;
          }

          const webReq = new Request(requestUrl, {
            method,
            headers: {
              'Content-Type':
                typeof req.headers['content-type'] === 'string'
                  ? req.headers['content-type']
                  : 'application/json',
            },
            body: bodyText,
          });

          const mergedEnv = { ...env, ...process.env };
          const webRes = await handleTitleDescriptionRequest(webReq, {
            geminiApiKey: mergedEnv.GEMINI_API_KEY,
            groqApiKey: mergedEnv.GROQ_API_KEY,
            routingPolicy: readRoutingPolicyFromEnv(mergedEnv),
          });

          res.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          const responseBody = await webRes.text();
          res.end(responseBody);
        } catch {
          sendJsonError(
            res,
            500,
            'PROVIDER_ERROR',
            'Unexpected server error while generating titles and description.'
          );
        }
      });

      server.middlewares.use('/api/summarize-transcript', async (req, res) => {
        try {
          const method = req.method || 'GET';
          const host = req.headers.host || 'localhost:3000';
          const requestUrl = `http://${host}/api/summarize-transcript${req.url || ''}`;

          let bodyText: string | undefined;
          if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
            const read = await readNodeRequestBody(req, MAX_SUMMARIZE_BODY_BYTES);
            if (!read.ok) {
              if (read.tooLarge) {
                sendJsonError(
                  res,
                  413,
                  'PAYLOAD_TOO_LARGE',
                  'Transcript request exceeds the maximum supported size (48,000 characters).'
                );
              } else {
                sendJsonError(res, 400, 'INVALID_INPUT', 'Unable to read request body.');
              }
              return;
            }
            bodyText = read.text;
          }

          const webReq = new Request(requestUrl, {
            method,
            headers: {
              'Content-Type':
                typeof req.headers['content-type'] === 'string'
                  ? req.headers['content-type']
                  : 'application/json',
            },
            body: bodyText,
          });

          const mergedEnv = { ...env, ...process.env };
          const webRes = await handleSummarizeTranscriptRequest(webReq, {
            geminiApiKey: mergedEnv.GEMINI_API_KEY,
            groqApiKey: mergedEnv.GROQ_API_KEY,
            routingPolicy: readRoutingPolicyFromEnv(mergedEnv),
          });

          res.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          const responseBody = await webRes.text();
          res.end(responseBody);
        } catch {
          sendJsonError(
            res,
            500,
            'PROVIDER_ERROR',
            'Unexpected server error while summarizing transcript.'
          );
        }
      });

      server.middlewares.use('/api/generate-tags', async (req, res) => {
        try {
          const method = req.method || 'GET';
          const host = req.headers.host || 'localhost:3000';
          const requestUrl = `http://${host}/api/generate-tags${req.url || ''}`;

          let bodyText: string | undefined;
          if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
            const read = await readNodeRequestBody(req, MAX_TAGS_BODY_BYTES);
            if (!read.ok) {
              if (read.tooLarge) {
                sendJsonError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
              } else {
                sendJsonError(res, 400, 'INVALID_INPUT', 'Unable to read request body.');
              }
              return;
            }
            bodyText = read.text;
          }

          const webReq = new Request(requestUrl, {
            method,
            headers: {
              'Content-Type':
                typeof req.headers['content-type'] === 'string'
                  ? req.headers['content-type']
                  : 'application/json',
            },
            body: bodyText,
          });

          const mergedEnv = { ...env, ...process.env };
          const webRes = await handleGenerateTagsRequest(webReq, {
            geminiApiKey: mergedEnv.GEMINI_API_KEY,
            groqApiKey: mergedEnv.GROQ_API_KEY,
            routingPolicy: readRoutingPolicyFromEnv(mergedEnv),
          });

          res.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          const responseBody = await webRes.text();
          res.end(responseBody);
        } catch {
          sendJsonError(
            res,
            500,
            'PROVIDER_ERROR',
            'Unexpected server error while generating tags.'
          );
        }
      });

      server.middlewares.use('/api/admin/ai-status', async (req, res) => {
        try {
          const mergedEnv = { ...env, ...process.env };
          const host = req.headers.host || 'localhost:3000';
          const requestUrl = `http://${host}/api/admin/ai-status${req.url || ''}`;
          const headers = new Headers();
          if (typeof req.headers.authorization === 'string') {
            headers.set('authorization', req.headers.authorization);
          }
          const webReq = new Request(requestUrl, {
            method: req.method || 'GET',
            headers,
          });

          const webRes = await handleAiStatusRequest(webReq, {
            adminToken: mergedEnv.AI_ADMIN_TOKEN,
            geminiApiKey: mergedEnv.GEMINI_API_KEY,
            groqApiKey: mergedEnv.GROQ_API_KEY,
            env: mergedEnv,
          });

          res.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          res.end(await webRes.text());
        } catch {
          sendJsonError(
            res,
            500,
            'PROVIDER_ERROR',
            'Unexpected server error while generating AI status report.'
          );
        }
      });

      const mountGrowthMiddleware = (
        mountPath: string,
        maxBytes: number,
        handler: (webReq: Request, mergedEnv: Record<string, string | undefined>) => Promise<Response>
      ) => {
        server.middlewares.use(mountPath, async (req, res) => {
          try {
            const method = req.method || 'GET';
            const host = req.headers.host || 'localhost:3000';
            const requestUrl = `http://${host}${mountPath}${req.url || ''}`;
            const headers = new Headers();
            if (typeof req.headers.authorization === 'string') {
              headers.set('authorization', req.headers.authorization);
            }
            if (typeof req.headers['content-type'] === 'string') {
              headers.set('content-type', req.headers['content-type']);
            }
            let bodyText: string | undefined;
            if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
              const read = await readNodeRequestBody(req, maxBytes);
              if (!read.ok) {
                sendJsonError(
                  res,
                  read.tooLarge ? 413 : 400,
                  read.tooLarge ? 'PAYLOAD_TOO_LARGE' : 'INVALID_INPUT',
                  read.tooLarge ? 'Request body is too large.' : 'Unable to read request body.'
                );
                return;
              }
              bodyText = read.text;
            }
            const webReq = new Request(requestUrl, {
              method,
              headers,
              body: bodyText,
            });
            const mergedEnv = { ...env, ...process.env };
            const webRes = await handler(webReq, mergedEnv);
            res.statusCode = webRes.status;
            webRes.headers.forEach((value, key) => {
              res.setHeader(key, value);
            });
            res.end(await webRes.text());
          } catch {
            sendJsonError(res, 500, 'SERVER_ERROR', `Unexpected server error on ${mountPath}.`);
          }
        });
      };

      mountGrowthMiddleware('/api/firebase-config', 8_192, handleFirebaseConfigRequest);
      mountGrowthMiddleware('/api/admin/growth-ai', 262_144, handleGrowthAiRequest);
      mountGrowthMiddleware('/api/admin/integrations', 32_768, handleIntegrationsRequest);
      mountGrowthMiddleware('/api/admin/diagnostics', 32_768, handleDiagnosticsRequest);
      mountGrowthMiddleware('/api/admin/db-health', 8_192, handleDbHealthRequest);
      mountGrowthMiddleware('/api/admin/session', 8_192, handleAdminSessionRequest);
    },
  };
}
