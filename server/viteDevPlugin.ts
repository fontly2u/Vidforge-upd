import type { Plugin } from 'vite';
import { loadEnv } from 'vite';
import { handleYouTubeMetadataRequest } from './youtubeMetadata.ts';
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
import { readRoutingPolicyFromEnv } from './modelRegistry.ts';
import {
  buildPublicSecurityConfig,
  enforceSecurityGateway,
} from './securityGuard.ts';
import { logSafeDiagnostic } from './diagnostics.ts';
import { SENSITIVE_JSON_HEADERS } from './httpHeaders.ts';
import {
  handleTranscriptRequest,
  MAX_TRANSCRIPT_BODY_BYTES,
} from './transcriptService.ts';

declare const process: { env: Record<string, string | undefined>; cwd: () => string };

const MAX_DEV_BODY_BYTES = 16_384;

interface NodeReqLike {
  method?: string;
  url?: string;
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
  on: (event: string, listener: (...args: unknown[]) => void) => void;
  off?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
  destroy: () => void;
}

interface NodeResLike {
  statusCode: number;
  writableEnded?: boolean;
  setHeader: (key: string, value: string) => void;
  end: (body?: string) => void;
  write: (chunk: string | Uint8Array) => void;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  off?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
}

async function readDevEnvLocalValue(
  mergedEnv: Record<string, string | undefined>,
  key: string,
  placeholder?: string
): Promise<string | undefined> {
  const existing = mergedEnv[key]?.trim();
  if (existing && existing !== placeholder) {
    return existing;
  }
  try {
    const fs = await import('node:fs');
    if (fs.existsSync('.env.local')) {
      const envContent = fs.readFileSync('.env.local', 'utf8');
      const regex = new RegExp(`^${key}=(.+)$`, 'm');
      const match = envContent.match(regex);
      const val = match?.[1]?.trim();
      if (val && val !== placeholder) {
        return val;
      }
    }
  } catch {
    // Ignore local .env.local read errors
  }
  return undefined;
}

function readNodeRequestBody(
  req: NodeReqLike,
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
  res: NodeResLike,
  status: number,
  code: string,
  message: string
) {
  res.statusCode = status;
  for (const [key, val] of Object.entries(SENSITIVE_JSON_HEADERS)) {
    res.setHeader(key, val);
  }
  res.end(JSON.stringify({ error: { code, message } }));
}

async function sendWebResponse(res: NodeResLike, webRes: Response): Promise<void> {
  res.statusCode = webRes.status;
  webRes.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });
  res.end(await webRes.text());
}

/**
 * Builds Web Headers forwarding only expected non-spoofable headers.
 * Never forwards client-supplied X-Forwarded-For / X-Real-IP headers into the gateway.
 */
function buildGatewayHeaders(req: NodeReqLike): Headers {
  const headers = new Headers();
  const forwardNames = [
    'content-type',
    'content-length',
    'accept',
    'host',
    'authorization',
    'x-turnstile-token',
  ];
  for (const name of forwardNames) {
    const val = req.headers[name];
    if (typeof val === 'string' && val.trim()) {
      headers.set(name, val);
    }
  }
  return headers;
}

function attachDisconnectAbort(
  nodeReq: NodeReqLike,
  nodeRes: NodeResLike
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const onReqAborted = () => controller.abort();
  const onResClose = () => {
    if (!nodeRes.writableEnded) {
      controller.abort();
    }
  };
  nodeReq.on('aborted', onReqAborted);
  nodeRes.on?.('close', onResClose);
  const cleanup = () => {
    if (nodeReq.off) nodeReq.off('aborted', onReqAborted);
    else nodeReq.removeListener?.('aborted', onReqAborted);
    if (nodeRes.off) nodeRes.off('close', onResClose);
    else nodeRes.removeListener?.('close', onResClose);
  };
  return { signal: controller.signal, cleanup };
}

/**
 * Dev-only Vite middleware plugin so /api/* routes share the exact same
 * backend logic and security gateway locally during `npm run dev`
 * without adding Express or extra packages.
 * Reads API keys strictly server-side (never exposed via VITE_*).
 */
export function youtubeApiDevPlugin(): Plugin {
  return {
    name: 'vidforge-youtube-api-dev',
    apply: 'serve',
    configureServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), '');

      server.middlewares.use('/api/security-config', async (req, res) => {
        try {
          const nodeReq = req as unknown as NodeReqLike;
          const nodeRes = res as unknown as NodeResLike;
          const mergedEnv = { ...env, ...process.env };
          const host = (typeof req.headers.host === 'string' && req.headers.host) || 'localhost:3000';
          const webReq = new Request(`http://${host}/api/security-config${req.url || ''}`, {
            method: req.method || 'GET',
            headers: buildGatewayHeaders(nodeReq),
          });

          const gate = await enforceSecurityGateway(webReq, 'security-config', {
            env: mergedEnv,
            trustedIp: nodeReq.socket?.remoteAddress,
            allowDevBypass: true,
          });
          if (!gate.ok) {
            await sendWebResponse(nodeRes, gate.response);
            return;
          }

          nodeRes.statusCode = 200;
          for (const [key, val] of Object.entries(SENSITIVE_JSON_HEADERS)) {
            nodeRes.setHeader(key, val);
          }
          nodeRes.end(JSON.stringify(buildPublicSecurityConfig(mergedEnv)));
        } catch (err) {
          logSafeDiagnostic('error', 'dev-security-config', String(err ?? 'Unexpected error'));
          sendJsonError(res as unknown as NodeResLike, 500, 'SERVER_ERROR', 'Unexpected server error.');
        }
      });

      server.middlewares.use('/api/youtube-metadata', async (req, res) => {
        try {
          const nodeReq = req as unknown as NodeReqLike;
          const nodeRes = res as unknown as NodeResLike;
          const mergedEnv = { ...env, ...process.env };
          const host = (typeof req.headers.host === 'string' && req.headers.host) || 'localhost:3000';
          const requestUrl = `http://${host}/api/youtube-metadata${req.url || ''}`;
          const webReq = new Request(requestUrl, {
            method: req.method || 'GET',
            headers: buildGatewayHeaders(nodeReq),
          });

          const gate = await enforceSecurityGateway(webReq, 'youtube-metadata', {
            env: mergedEnv,
            trustedIp: nodeReq.socket?.remoteAddress,
            allowDevBypass: true,
          });
          if (!gate.ok) {
            await sendWebResponse(nodeRes, gate.response);
            return;
          }

          const apiKey = mergedEnv.YOUTUBE_API_KEY;
          const webRes = await handleYouTubeMetadataRequest(gate.request, apiKey);
          await sendWebResponse(nodeRes, webRes);
        } catch (err) {
          logSafeDiagnostic('error', 'dev-youtube-metadata', String(err ?? 'Unexpected error'));
          sendJsonError(
            res as unknown as NodeResLike,
            500,
            'UPSTREAM_ERROR',
            'Unexpected server error while processing the request.'
          );
        }
      });

      server.middlewares.use('/api/transcript', async (req, res) => {
        const nodeReq = req as unknown as NodeReqLike;
        const nodeRes = res as unknown as NodeResLike;
        const requestAbort = new AbortController();

        const onReqAborted = () => {
          requestAbort.abort();
        };
        const onResClose = () => {
          if (!nodeRes.writableEnded) {
            requestAbort.abort();
          }
        };

        nodeReq.on('aborted', onReqAborted);
        nodeRes.on?.('close', onResClose);

        const cleanupListeners = () => {
          if (nodeReq.off) nodeReq.off('aborted', onReqAborted);
          else nodeReq.removeListener?.('aborted', onReqAborted);
          if (nodeRes.off) nodeRes.off('close', onResClose);
          else nodeRes.removeListener?.('close', onResClose);
        };

        try {
          const method = req.method || 'GET';
          const mergedEnv = { ...env, ...process.env };
          const host = (typeof req.headers.host === 'string' && req.headers.host) || 'localhost:3000';
          const requestUrl = `http://${host}/api/transcript${req.url || ''}`;

          let bodyText: string | undefined;
          if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
            const read = await readNodeRequestBody(nodeReq, MAX_TRANSCRIPT_BODY_BYTES);
            if (!read.ok) {
              if (read.tooLarge) {
                sendJsonError(nodeRes, 413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds the 4 KB limit.');
              } else {
                sendJsonError(nodeRes, 400, 'INVALID_INPUT', 'Unable to read request body.');
              }
              return;
            }
            bodyText = read.text;
          }

          const webReq = new Request(requestUrl, {
            method,
            headers: buildGatewayHeaders(nodeReq),
            body: bodyText,
          });

          const gate = await enforceSecurityGateway(webReq, 'transcript', {
            env: mergedEnv,
            trustedIp: nodeReq.socket?.remoteAddress,
            allowDevBypass: true,
          });
          if (!gate.ok) {
            await sendWebResponse(nodeRes, gate.response);
            return;
          }

          const devGeminiKey = await readDevEnvLocalValue(
            mergedEnv,
            'GEMINI_API_KEY',
            'MY_GEMINI_API_KEY'
          );
          const devYoutubeKey = await readDevEnvLocalValue(mergedEnv, 'YOUTUBE_API_KEY');

          const webRes = await handleTranscriptRequest(gate.request, {
            geminiApiKey: devGeminiKey,
            youtubeApiKey: devYoutubeKey,
            env: mergedEnv,
            abortSignal: requestAbort.signal,
          });

          if (!webRes.body) {
            await sendWebResponse(nodeRes, webRes);
            return;
          }

          nodeRes.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => {
            nodeRes.setHeader(key, value);
          });

          const reader = webRes.body.getReader();
          try {
            while (true) {
              if (requestAbort.signal.aborted) {
                await reader.cancel().catch(() => {});
                break;
              }
              const { done, value } = await reader.read();
              if (done) break;
              if (value && value.byteLength > 0 && !nodeRes.writableEnded) {
                nodeRes.write(value);
              }
            }
          } finally {
            if (!nodeRes.writableEnded) {
              nodeRes.end();
            }
          }
        } catch (err) {
          logSafeDiagnostic('error', 'dev-transcript', String(err ?? 'Unexpected error'));
          if (!nodeRes.writableEnded) {
            sendJsonError(
              nodeRes,
              500,
              'SERVER_ERROR',
              'Unexpected server error while processing the transcript request.'
            );
          }
        } finally {
          cleanupListeners();
        }
      });

      server.middlewares.use('/api/generate-title-description', async (req, res) => {
        const nodeReq = req as unknown as NodeReqLike;
        const nodeRes = res as unknown as NodeResLike;
        const disconnect = attachDisconnectAbort(nodeReq, nodeRes);
        try {
          const method = req.method || 'GET';
          const host = (typeof req.headers.host === 'string' && req.headers.host) || 'localhost:3000';
          const requestUrl = `http://${host}/api/generate-title-description${req.url || ''}`;

          let bodyText: string | undefined;
          if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
            const read = await readNodeRequestBody(nodeReq, MAX_DEV_BODY_BYTES);
            if (!read.ok) {
              if (read.tooLarge) {
                sendJsonError(nodeRes, 413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
              } else {
                sendJsonError(nodeRes, 400, 'INVALID_INPUT', 'Unable to read request body.');
              }
              return;
            }
            bodyText = read.text;
          }

          const webReq = new Request(requestUrl, {
            method,
            headers: buildGatewayHeaders(nodeReq),
            body: bodyText,
            signal: disconnect.signal,
          });

          const mergedEnv = { ...env, ...process.env };
          const gate = await enforceSecurityGateway(webReq, 'generate-title-description', {
            env: mergedEnv,
            trustedIp: nodeReq.socket?.remoteAddress,
            allowDevBypass: true,
          });
          if (!gate.ok) {
            await sendWebResponse(nodeRes, gate.response);
            return;
          }

          const webRes = await handleTitleDescriptionRequest(gate.request, {
            geminiApiKey: mergedEnv.GEMINI_API_KEY,
            groqApiKey: mergedEnv.GROQ_API_KEY,
            routingPolicy: readRoutingPolicyFromEnv(mergedEnv),
          });
          await sendWebResponse(nodeRes, webRes);
        } catch (err) {
          logSafeDiagnostic('error', 'dev-title-desc', String(err ?? 'Unexpected error'));
          if (!nodeRes.writableEnded) {
            sendJsonError(
              nodeRes,
              500,
              'PROVIDER_ERROR',
              'Unexpected server error while generating titles and description.'
            );
          }
        } finally {
          disconnect.cleanup();
        }
      });

      server.middlewares.use('/api/summarize-transcript', async (req, res) => {
        const nodeReq = req as unknown as NodeReqLike;
        const nodeRes = res as unknown as NodeResLike;
        const disconnect = attachDisconnectAbort(nodeReq, nodeRes);
        try {
          const method = req.method || 'GET';
          const host = (typeof req.headers.host === 'string' && req.headers.host) || 'localhost:3000';
          const requestUrl = `http://${host}/api/summarize-transcript${req.url || ''}`;

          let bodyText: string | undefined;
          if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
            const read = await readNodeRequestBody(nodeReq, MAX_SUMMARIZE_BODY_BYTES);
            if (!read.ok) {
              if (read.tooLarge) {
                sendJsonError(
                  nodeRes,
                  413,
                  'PAYLOAD_TOO_LARGE',
                  'Transcript request exceeds the maximum supported size (48,000 characters).'
                );
              } else {
                sendJsonError(nodeRes, 400, 'INVALID_INPUT', 'Unable to read request body.');
              }
              return;
            }
            bodyText = read.text;
          }

          const webReq = new Request(requestUrl, {
            method,
            headers: buildGatewayHeaders(nodeReq),
            body: bodyText,
            signal: disconnect.signal,
          });

          const mergedEnv = { ...env, ...process.env };
          const gate = await enforceSecurityGateway(webReq, 'summarize-transcript', {
            env: mergedEnv,
            trustedIp: nodeReq.socket?.remoteAddress,
            allowDevBypass: true,
          });
          if (!gate.ok) {
            await sendWebResponse(nodeRes, gate.response);
            return;
          }

          const webRes = await handleSummarizeTranscriptRequest(gate.request, {
            geminiApiKey: mergedEnv.GEMINI_API_KEY,
            groqApiKey: mergedEnv.GROQ_API_KEY,
            routingPolicy: readRoutingPolicyFromEnv(mergedEnv),
            env: mergedEnv,
          });
          await sendWebResponse(nodeRes, webRes);
        } catch (err) {
          logSafeDiagnostic('error', 'dev-summarize', String(err ?? 'Unexpected error'));
          if (!nodeRes.writableEnded) {
            sendJsonError(
              nodeRes,
              500,
              'PROVIDER_ERROR',
              'Unexpected server error while summarizing transcript.'
            );
          }
        } finally {
          disconnect.cleanup();
        }
      });

      server.middlewares.use('/api/generate-tags', async (req, res) => {
        const nodeReq = req as unknown as NodeReqLike;
        const nodeRes = res as unknown as NodeResLike;
        const disconnect = attachDisconnectAbort(nodeReq, nodeRes);
        try {
          const method = req.method || 'GET';
          const host = (typeof req.headers.host === 'string' && req.headers.host) || 'localhost:3000';
          const requestUrl = `http://${host}/api/generate-tags${req.url || ''}`;

          let bodyText: string | undefined;
          if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
            const read = await readNodeRequestBody(nodeReq, MAX_TAGS_BODY_BYTES);
            if (!read.ok) {
              if (read.tooLarge) {
                sendJsonError(nodeRes, 413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
              } else {
                sendJsonError(nodeRes, 400, 'INVALID_INPUT', 'Unable to read request body.');
              }
              return;
            }
            bodyText = read.text;
          }

          const webReq = new Request(requestUrl, {
            method,
            headers: buildGatewayHeaders(nodeReq),
            body: bodyText,
            signal: disconnect.signal,
          });

          const mergedEnv = { ...env, ...process.env };
          const gate = await enforceSecurityGateway(webReq, 'generate-tags', {
            env: mergedEnv,
            trustedIp: nodeReq.socket?.remoteAddress,
            allowDevBypass: true,
          });
          if (!gate.ok) {
            await sendWebResponse(nodeRes, gate.response);
            return;
          }

          const webRes = await handleGenerateTagsRequest(gate.request, {
            geminiApiKey: mergedEnv.GEMINI_API_KEY,
            groqApiKey: mergedEnv.GROQ_API_KEY,
            routingPolicy: readRoutingPolicyFromEnv(mergedEnv),
          });
          await sendWebResponse(nodeRes, webRes);
        } catch (err) {
          logSafeDiagnostic('error', 'dev-generate-tags', String(err ?? 'Unexpected error'));
          if (!nodeRes.writableEnded) {
            sendJsonError(
              nodeRes,
              500,
              'PROVIDER_ERROR',
              'Unexpected server error while generating tags.'
            );
          }
        } finally {
          disconnect.cleanup();
        }
      });

      server.middlewares.use('/api/admin/ai-status', async (req, res) => {
        const nodeReq = req as unknown as NodeReqLike;
        const nodeRes = res as unknown as NodeResLike;
        try {
          const mergedEnv = { ...env, ...process.env };
          const host = (typeof req.headers.host === 'string' && req.headers.host) || 'localhost:3000';
          const requestUrl = `http://${host}/api/admin/ai-status${req.url || ''}`;
          const webReq = new Request(requestUrl, {
            method: req.method || 'GET',
            headers: buildGatewayHeaders(nodeReq),
          });

          const gate = await enforceSecurityGateway(webReq, 'admin-ai-status', {
            env: mergedEnv,
            trustedIp: nodeReq.socket?.remoteAddress,
            allowDevBypass: true,
          });
          if (!gate.ok) {
            await sendWebResponse(nodeRes, gate.response);
            return;
          }

          const webRes = await handleAiStatusRequest(gate.request, {
            adminToken: mergedEnv.AI_ADMIN_TOKEN,
            geminiApiKey: mergedEnv.GEMINI_API_KEY,
            groqApiKey: mergedEnv.GROQ_API_KEY,
            env: mergedEnv,
            trustedIp: nodeReq.socket?.remoteAddress,
            allowDevBypass: true,
          });
          await sendWebResponse(nodeRes, webRes);
        } catch (err) {
          logSafeDiagnostic('error', 'dev-admin-ai-status', String(err ?? 'Unexpected error'));
          sendJsonError(
            nodeRes,
            500,
            'PROVIDER_ERROR',
            'Unexpected server error while generating AI status report.'
          );
        }
      });
    },
  };
}
