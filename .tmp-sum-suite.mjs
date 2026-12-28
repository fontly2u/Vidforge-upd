// server/aiProvider.ts
import { GoogleGenAI } from "@google/genai";
var GEMINI_MODEL = "gemini-3.5-flash-lite";
var GROQ_MODEL = "openai/gpt-oss-120b";
var GROQ_CHAT_COMPLETIONS_URL = "https://api.groq.com/openai/v1/chat/completions";
var DEFAULT_PROVIDER_TIMEOUT_MS = 25e3;
var ProviderError = class extends Error {
  code;
  fallbackEligible;
  constructor(code, message, fallbackEligible) {
    super(message);
    this.name = "ProviderError";
    this.code = code;
    this.fallbackEligible = fallbackEligible;
  }
};
function classifyHttpOrSdkError(err) {
  if (err instanceof ProviderError) return err;
  const baseMessage = err instanceof Error ? err.message : String(err ?? "");
  const rawBody = err && typeof err === "object" && typeof err.body === "string" ? err.body : "";
  const combined = `${baseMessage}
${rawBody}`;
  const statusMatch = err?.status ?? err?.statusCode ?? (() => {
    const m = baseMessage.match(/^(?:HTTP\s+)?(400|401|403|404|408|429|500|502|503|504)\b/i);
    return m ? Number(m[1]) : void 0;
  })();
  const name = err instanceof Error ? err.name : "";
  if (name === "TimeoutError" || name === "AbortError" || /timed?\s*out/i.test(combined)) {
    return new ProviderError("TIMEOUT", "The AI provider timed out.", true);
  }
  if (statusMatch === 429 || /RESOURCE_EXHAUSTED|rate[_\s]?limit|quota/i.test(combined)) {
    return new ProviderError("RATE_LIMIT", "AI provider rate limit or quota reached.", true);
  }
  if (statusMatch === 404 || /NOT_FOUND|model.*not.*found|decommissioned|unavailable/i.test(combined)) {
    return new ProviderError("UNAVAILABLE", "Requested AI model is temporarily unavailable.", true);
  }
  if (statusMatch === 408 || statusMatch !== void 0 && statusMatch >= 500) {
    return new ProviderError(
      "UNAVAILABLE",
      "AI provider experienced a temporary service error.",
      true
    );
  }
  const isKeyOrAuthError = statusMatch === 401 || statusMatch === 403 || /API_KEY_INVALID|API key not valid|invalid api key|PERMISSION_DENIED|invalid_api_key/i.test(
    combined
  );
  if (isKeyOrAuthError) {
    return new ProviderError(
      "UNAVAILABLE",
      "AI provider authentication failed or the configured API key is invalid.",
      true
    );
  }
  if (statusMatch === 400) {
    return new ProviderError(
      "BAD_REQUEST",
      "AI request was rejected due to an invalid request.",
      false
    );
  }
  return new ProviderError("UNAVAILABLE", "Unable to reach the AI provider.", true);
}
async function withTimeout(promise, ms, controller) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller?.abort();
          reject(new ProviderError("TIMEOUT", "The AI provider request timed out.", true));
        }, ms);
      })
    ]);
  } finally {
    if (timer !== void 0) clearTimeout(timer);
  }
}
function stripJsonFences(text) {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) return fenced[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}
async function invokeGeminiJson(options) {
  const timeoutMs = options.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS;
  const ai = new GoogleGenAI({
    apiKey: options.apiKey.trim(),
    httpOptions: {
      headers: { "User-Agent": "aistudio-build" },
      timeout: timeoutMs
    }
  });
  const generationConfig = {
    thinking_level: "minimal",
    max_output_tokens: options.maxOutputTokens ?? 4096
  };
  if (options.regenerate) {
    generationConfig.seed = Math.floor(Math.random() * 2e9) + 1;
  }
  const interaction = await withTimeout(
    ai.interactions.create(
      {
        model: GEMINI_MODEL,
        input: options.userPrompt,
        system_instruction: options.systemInstruction,
        generation_config: generationConfig,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: options.schema
        },
        store: false
      },
      { maxRetries: 0 }
    ),
    timeoutMs
  );
  const text = interaction.output_text;
  if (!text || !text.trim()) {
    throw new ProviderError("INVALID_OUTPUT", "Gemini returned an empty response.", true);
  }
  return text;
}
async function invokeGroqJson(options) {
  const timeoutMs = options.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS;
  const controller = new AbortController();
  const payload = {
    model: GROQ_MODEL,
    messages: [
      { role: "system", content: options.systemInstruction },
      { role: "user", content: options.userPrompt }
    ],
    response_format: { type: "json_object" },
    max_tokens: options.maxTokens ?? 3200,
    temperature: options.temperature ?? 0.4,
    reasoning_effort: "low"
  };
  let res;
  try {
    res = await withTimeout(
      fetch(GROQ_CHAT_COMPLETIONS_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${options.apiKey.trim()}`,
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      }),
      timeoutMs,
      controller
    );
  } catch (err) {
    throw classifyHttpOrSdkError(err);
  }
  if (!res.ok) {
    let reason = "";
    try {
      const errJson = await res.json();
      reason = errJson?.error?.code || errJson?.error?.message || "";
    } catch {
      reason = "";
    }
    const err = new Error(`${res.status} ${reason}`);
    err.status = res.status;
    throw classifyHttpOrSdkError(err);
  }
  let data;
  try {
    data = await res.json();
  } catch {
    throw new ProviderError("INVALID_OUTPUT", "Groq returned malformed JSON envelope.", true);
  }
  const content = data?.choices?.[0]?.message?.content;
  if (!content || !content.trim()) {
    throw new ProviderError("INVALID_OUTPUT", "Groq returned an empty response.", true);
  }
  return content;
}
async function executeWithAiFailover(options) {
  const geminiKey = options.geminiApiKey?.trim() || "";
  const groqKey = options.groqApiKey?.trim() || "";
  if (!geminiKey && !groqKey) {
    return {
      ok: false,
      status: 503,
      code: "MISSING_CONFIG",
      message: "AI generation is not configured on the server. Add GEMINI_API_KEY (and optional GROQ_API_KEY fallback) in the environment."
    };
  }
  let geminiFailure = null;
  if (geminiKey) {
    try {
      const rawOutput = options.callGeminiOverride ? await options.callGeminiOverride(options.systemInstruction, options.userPrompt, geminiKey) : await invokeGeminiJson({
        systemInstruction: options.systemInstruction,
        userPrompt: options.userPrompt,
        schema: options.geminiSchema,
        apiKey: geminiKey,
        maxOutputTokens: options.geminiMaxOutputTokens,
        regenerate: options.regenerate,
        timeoutMs: options.timeoutMs
      });
      const checked = options.validate(rawOutput);
      if (checked.ok) {
        return {
          ok: true,
          result: {
            data: checked.data,
            provider: "gemini",
            model: GEMINI_MODEL,
            fallbackUsed: false
          }
        };
      }
      console.warn(`[${options.label}] gemini validation failed:`, checked.reason);
      geminiFailure = new ProviderError("INVALID_OUTPUT", checked.reason, true);
    } catch (err) {
      geminiFailure = classifyHttpOrSdkError(err);
      if (!geminiFailure.fallbackEligible) {
        return {
          ok: false,
          status: 400,
          code: "PROVIDER_ERROR",
          message: "The AI request could not be processed. Please adjust your input and try again."
        };
      }
    }
  } else {
    geminiFailure = new ProviderError("MISSING_KEY", "Primary provider key missing.", true);
  }
  if (groqKey && geminiFailure.fallbackEligible) {
    try {
      const rawOutput = options.callGroqOverride ? await options.callGroqOverride(options.systemInstruction, options.userPrompt, groqKey) : await invokeGroqJson({
        systemInstruction: options.systemInstruction,
        userPrompt: options.userPrompt,
        apiKey: groqKey,
        maxTokens: options.groqMaxTokens,
        temperature: options.groqTemperature,
        timeoutMs: options.timeoutMs
      });
      const checked = options.validate(rawOutput);
      if (checked.ok) {
        return {
          ok: true,
          result: {
            data: checked.data,
            provider: "groq",
            model: GROQ_MODEL,
            fallbackUsed: true
          }
        };
      }
      console.warn(`[${options.label}] groq validation failed:`, checked.reason);
      return {
        ok: false,
        status: 502,
        code: "INVALID_MODEL_OUTPUT",
        message: "Both AI providers returned incomplete or invalid results. Please try again."
      };
    } catch (err) {
      const groqFailure = classifyHttpOrSdkError(err);
      if (groqFailure.code === "RATE_LIMIT" && geminiFailure.code === "RATE_LIMIT") {
        return {
          ok: false,
          status: 429,
          code: "PROVIDER_RATE_LIMIT",
          message: "Both Gemini and Groq free-tier rate limits are temporarily reached. Please wait a minute and try again."
        };
      }
      if (groqFailure.code === "TIMEOUT") {
        return {
          ok: false,
          status: 504,
          code: "PROVIDER_TIMEOUT",
          message: "Both AI providers timed out while processing your request. Please try again."
        };
      }
      return {
        ok: false,
        status: 502,
        code: "PROVIDER_ERROR",
        message: "Unable to complete the request right now because both AI providers are temporarily unavailable. Please try again shortly."
      };
    }
  }
  if (geminiFailure.code === "RATE_LIMIT") {
    return {
      ok: false,
      status: 429,
      code: "PROVIDER_RATE_LIMIT",
      message: "Gemini free-tier rate limit reached and no fallback provider is configured. Please wait and try again."
    };
  }
  if (geminiFailure.code === "TIMEOUT") {
    return {
      ok: false,
      status: 504,
      code: "PROVIDER_TIMEOUT",
      message: "Gemini timed out while processing your request. Please try again."
    };
  }
  if (geminiFailure.code === "INVALID_OUTPUT") {
    return {
      ok: false,
      status: 502,
      code: "INVALID_MODEL_OUTPUT",
      message: "Gemini returned an incomplete response. Please try again."
    };
  }
  return {
    ok: false,
    status: 502,
    code: "PROVIDER_ERROR",
    message: "Unable to complete the request right now. Please try again shortly."
  };
}

// server/transcriptSummarizer.ts
var MIN_TRANSCRIPT_CHARS = 30;
var SINGLE_PASS_MAX_CHARS = 12e3;
var CHUNK_TARGET_CHARS = 1e4;
var MAX_CHUNKS = 5;
var MAX_TRANSCRIPT_CHARS = 48e3;
var MAX_SUMMARIZE_BODY_BYTES = 8e4;
var JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff"
};
function jsonResponse(body, status) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}
function errorResponse(code, message, status) {
  return jsonResponse({ error: { code, message } }, status);
}
var TIMESTAMP_GLOBAL_RE = /(?:\[\s*)?(\b\d{1,2}:\d{2}(?::\d{2})?\b)(?:\s*\])?/g;
var ANY_TIMESTAMP_RE = /\b\d{1,2}:\d{2}(?::\d{2})?\b/;
function normalizeTimestampKey(ts) {
  const parts = ts.trim().replace(/[[\]]/g, "").split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return "";
  if (parts.length === 3) {
    const [h, m, s] = parts;
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  }
  if (parts.length === 2) {
    const [m, s] = parts;
    return `${m}:${String(s).padStart(2, "0")}`;
  }
  return "";
}
function formatCanonicalTimestamp(ts) {
  const parts = ts.trim().replace(/[[\]]/g, "").split(":").map((p) => Number(p));
  if (parts.length === 3 && parts[0] > 0) {
    return `${String(parts[0]).padStart(2, "0")}:${String(parts[1]).padStart(2, "0")}:${String(parts[2]).padStart(2, "0")}`;
  }
  if (parts.length === 3) {
    return `${String(parts[1]).padStart(2, "0")}:${String(parts[2]).padStart(2, "0")}`;
  }
  if (parts.length === 2) {
    return `${String(parts[0]).padStart(2, "0")}:${String(parts[1]).padStart(2, "0")}`;
  }
  return ts.trim();
}
function extractTranscriptTimestamps(transcript) {
  const found = /* @__PURE__ */ new Set();
  let match;
  TIMESTAMP_GLOBAL_RE.lastIndex = 0;
  while ((match = TIMESTAMP_GLOBAL_RE.exec(transcript)) !== null) {
    const key = normalizeTimestampKey(match[1]);
    if (key) found.add(key);
  }
  return found;
}
function chunkTranscript(transcript, maxChunkChars = CHUNK_TARGET_CHARS) {
  const normalized = transcript.replace(/\r\n/g, "\n").trim();
  if (normalized.length <= maxChunkChars) return [normalized];
  const lines = normalized.split("\n");
  const chunks = [];
  let current = "";
  const pushCurrent = () => {
    const trimmed = current.trim();
    if (trimmed) chunks.push(trimmed);
    current = "";
  };
  for (const rawLine of lines) {
    const line = rawLine;
    if (line.length > maxChunkChars) {
      pushCurrent();
      let remaining = line;
      while (remaining.length > maxChunkChars) {
        let cut = remaining.lastIndexOf(". ", maxChunkChars);
        if (cut < maxChunkChars * 0.5) cut = remaining.lastIndexOf(" ", maxChunkChars);
        if (cut < maxChunkChars * 0.5) cut = maxChunkChars;
        chunks.push(remaining.slice(0, cut + 1).trim());
        remaining = remaining.slice(cut + 1).trim();
      }
      if (remaining) current = remaining;
      continue;
    }
    const candidateLen = current.length === 0 ? line.length : current.length + 1 + line.length;
    if (candidateLen > maxChunkChars) {
      pushCurrent();
      current = line;
    } else {
      current = current.length === 0 ? line : `${current}
${line}`;
    }
  }
  pushCurrent();
  return chunks;
}
var FINAL_SUMMARY_SCHEMA = {
  type: "object",
  properties: {
    centralSubject: {
      type: "string",
      description: "Concise 1-sentence statement of the central topic of the transcript."
    },
    keyPoints: {
      type: "array",
      items: { type: "string" },
      description: "5 to 8 distinct, factual key points preserving names, numbers, and core ideas."
    },
    short: {
      type: "string",
      description: "Concise 2 to 4 sentence summary covering the entire transcript accurately."
    },
    detailed: {
      type: "array",
      description: "3 to 7 structured sections explaining important arguments and supporting details.",
      items: {
        type: "object",
        properties: {
          heading: { type: "string" },
          content: { type: "string" }
        },
        required: ["heading", "content"]
      }
    },
    takeaways: {
      type: "array",
      items: { type: "string" },
      description: "3 to 7 actionable lessons, conclusions, or recommendations explicitly supported by the transcript."
    },
    chapters: {
      type: "array",
      description: "3 to 8 ordered chapters. Only use exact timestamps present in the transcript; use null if no timestamps exist.",
      items: {
        type: "object",
        properties: {
          timestamp: { type: ["string", "null"] },
          title: { type: "string" },
          description: { type: "string" }
        },
        required: ["timestamp", "title", "description"]
      }
    }
  },
  required: ["centralSubject", "keyPoints", "short", "detailed", "takeaways", "chapters"]
};
var CHUNK_DIGEST_SCHEMA = {
  type: "object",
  properties: {
    sectionFocus: { type: "string" },
    factsAndPoints: {
      type: "array",
      items: { type: "string" }
    },
    takeaways: {
      type: "array",
      items: { type: "string" }
    },
    markers: {
      type: "array",
      items: {
        type: "object",
        properties: {
          timestamp: { type: ["string", "null"] },
          label: { type: "string" },
          summary: { type: "string" }
        },
        required: ["timestamp", "label", "summary"]
      }
    }
  },
  required: ["sectionFocus", "factsAndPoints", "takeaways", "markers"]
};
function asCleanString(value, maxLen) {
  if (typeof value !== "string") return "";
  return value.replace(/\r\n/g, "\n").trim().slice(0, maxLen);
}
function buildChunkSystemInstruction(hasTimestamps) {
  const tsInstruction = hasTimestamps ? "Preserve EXACT timestamps verbatim from the transcript text for `markers[].timestamp`. Never invent or alter a timestamp." : "This transcript contains NO timestamps. Set every `markers[].timestamp` to `null`. Never invent timestamps.";
  return [
    "You are an accurate transcript analyst extracting a lossless structured digest for one sequential chunk of a longer transcript.",
    "Keep every important name, number, statistic, argument, step, recipe measurement, date, or conclusion found in this chunk.",
    "Do NOT add outside knowledge, opinions, or unsupported claims. Do NOT repeat the same point.",
    tsInstruction,
    "",
    "Return ONLY a valid JSON object matching this exact camelCase shape:",
    "{",
    '  "sectionFocus": "string",',
    '  "factsAndPoints": ["string"],',
    '  "takeaways": ["string"],',
    '  "markers": [{ "timestamp": "MM:SS or null", "label": "string", "summary": "string" }]',
    "}"
  ].join("\n");
}
function buildFinalSystemInstruction(hasTimestamps, isSynthesized) {
  const tsRule = hasTimestamps ? 'The transcript includes real timestamps. For every chapter in `chapters`, set `timestamp` to an EXACT timestamp copied verbatim from the provided transcript/markers (e.g. "00:00", "01:45"). Do NOT invent, round, or interpolate timestamps.' : 'The transcript contains NO timestamps. You MUST set `timestamp` to `null` for EVERY item in `chapters`. NEVER invent "00:00", "01:30", or any timecode.';
  const sourceLabel = isSynthesized ? "ordered section digests extracted from the entire long transcript" : "the complete transcript supplied by the user";
  return [
    `You are an expert editorial summarizer analyzing ${sourceLabel}.`,
    "Your job is to produce an accurate, faithful, readable, multi-format summary strictly grounded in the provided text.",
    "",
    "STRICT ACCURACY RULES:",
    "1. Understand the whole text first and identify its real central subject.",
    "2. Preserve important names, numbers, dates, measurements, technical terms, and specific facts accurately.",
    "3. Distinguish major arguments/steps from minor passing examples.",
    "4. Never introduce outside facts, speculation, fake statistics, or claims absent from the transcript.",
    "5. Avoid repeating the same idea across bullets or sections.",
    `6. ${tsRule}`,
    "",
    "REQUIRED FIELDS:",
    "- `centralSubject`: 1 crisp sentence stating what the transcript is actually about.",
    "- `keyPoints`: 5 to 8 distinct, substantive bullet strings (no leading bullet characters).",
    "- `short`: A concise, clear 2 to 4 sentence summary of the entire transcript.",
    "- `detailed`: 3 to 7 ordered `{ heading, content }` sections covering the main arcs and supporting details thoroughly.",
    "- `takeaways`: 3 to 7 actionable lessons, conclusions, or recommendations actually supported by the transcript.",
    "- `chapters`: 3 to 8 ordered `{ timestamp, title, description }` entries reflecting real transitions in the transcript.",
    "",
    "Return ONLY a single valid JSON object matching this EXACT camelCase structure (no markdown fences, no commentary):",
    "{",
    '  "centralSubject": "string",',
    '  "keyPoints": ["string"],',
    '  "short": "string",',
    '  "detailed": [{ "heading": "string", "content": "string" }],',
    '  "takeaways": ["string"],',
    '  "chapters": [{ "timestamp": "MM:SS or null", "title": "string", "description": "string" }]',
    "}"
  ].join("\n");
}
function validateChunkDigest(rawText, allowedTimestamps) {
  let parsed;
  try {
    parsed = JSON.parse(stripJsonFences(rawText));
  } catch {
    return { ok: false, reason: "Chunk digest was not valid JSON." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "Chunk digest root must be an object." };
  }
  const root = parsed;
  const sectionFocus = asCleanString(root.sectionFocus, 400);
  const factsAndPoints = Array.isArray(root.factsAndPoints) ? root.factsAndPoints.map((x) => asCleanString(x, 400)).filter(Boolean).slice(0, 12) : [];
  const takeaways = Array.isArray(root.takeaways) ? root.takeaways.map((x) => asCleanString(x, 350)).filter(Boolean).slice(0, 8) : [];
  if (!sectionFocus || factsAndPoints.length < 1) {
    return { ok: false, reason: "Chunk digest is missing focus or points." };
  }
  const markers = [];
  if (Array.isArray(root.markers)) {
    for (const m of root.markers.slice(0, 6)) {
      if (!m || typeof m !== "object") continue;
      const item = m;
      const label = asCleanString(item.label, 120);
      const summary = asCleanString(item.summary, 300);
      if (!label) continue;
      let timestamp = null;
      if (allowedTimestamps.size > 0 && typeof item.timestamp === "string" && item.timestamp.trim()) {
        const key = normalizeTimestampKey(item.timestamp);
        if (key && allowedTimestamps.has(key)) {
          timestamp = formatCanonicalTimestamp(item.timestamp);
        }
      }
      markers.push({ timestamp, label, summary });
    }
  }
  return { ok: true, data: { sectionFocus, factsAndPoints, takeaways, markers } };
}
function normalizeStringList(raw, min, max, maxLen) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const item of raw) {
    const cleaned = asCleanString(item, maxLen).replace(/^[•\-*]\s+/, "").trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
  }
  if (out.length < min) return null;
  return out.slice(0, max);
}
function validateFinalSummary(rawText, allowedTimestamps, hasTimestamps) {
  let parsed;
  try {
    parsed = JSON.parse(stripJsonFences(rawText));
  } catch {
    return { ok: false, reason: "Summary output was not valid JSON." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "Summary output root must be a JSON object." };
  }
  const root = parsed;
  const centralSubject = asCleanString(root.centralSubject, 400);
  if (!centralSubject || centralSubject.length < 6) {
    return { ok: false, reason: "Missing central subject." };
  }
  const keyPoints = normalizeStringList(root.keyPoints, 3, 10, 450);
  if (!keyPoints) {
    return { ok: false, reason: "Key points list is missing or has too few items." };
  }
  const short = asCleanString(root.short, 1400);
  if (!short || short.length < 40) {
    return { ok: false, reason: "Short summary is missing or too brief." };
  }
  const detailed = [];
  if (!Array.isArray(root.detailed)) {
    return { ok: false, reason: "Detailed summary must be an array of sections." };
  }
  for (const sec of root.detailed.slice(0, 8)) {
    if (typeof sec === "string" && sec.trim().length > 15) {
      detailed.push({
        heading: `Section ${detailed.length + 1}`,
        content: asCleanString(sec, 1200)
      });
      continue;
    }
    if (!sec || typeof sec !== "object" || Array.isArray(sec)) continue;
    const s = sec;
    const heading = asCleanString(s.heading, 140);
    const content = asCleanString(s.content, 1200);
    if (heading && content && content.length >= 15) {
      detailed.push({ heading, content });
    }
  }
  if (detailed.length < 2) {
    return { ok: false, reason: "Detailed summary needs at least 2 complete sections." };
  }
  const takeaways = normalizeStringList(root.takeaways, 2, 8, 400);
  if (!takeaways) {
    return { ok: false, reason: "Takeaways list is missing or has too few items." };
  }
  if (!Array.isArray(root.chapters) || root.chapters.length < 2) {
    return { ok: false, reason: "Chapters array is missing or has too few sections." };
  }
  const chapters = [];
  for (const ch of root.chapters.slice(0, 10)) {
    if (!ch || typeof ch !== "object" || Array.isArray(ch)) {
      return { ok: false, reason: "Invalid chapter entry." };
    }
    const c = ch;
    const title = asCleanString(c.title, 140);
    const description = asCleanString(c.description, 400);
    if (!title || !description) continue;
    if (!hasTimestamps) {
      if (typeof c.timestamp === "string" && ANY_TIMESTAMP_RE.test(c.timestamp)) {
        return { ok: false, reason: "Model invented a chapter timestamp when the transcript has none." };
      }
      chapters.push({ timestamp: null, title, description });
    } else {
      if (typeof c.timestamp !== "string" || !c.timestamp.trim()) {
        chapters.push({ timestamp: null, title, description });
        continue;
      }
      const key = normalizeTimestampKey(c.timestamp);
      if (!key || !allowedTimestamps.has(key)) {
        return {
          ok: false,
          reason: `Model returned chapter timestamp "${c.timestamp}" not present in the source transcript.`
        };
      }
      chapters.push({ timestamp: formatCanonicalTimestamp(c.timestamp), title, description });
    }
  }
  if (chapters.length < 2) {
    return { ok: false, reason: "Not enough valid chapters were returned." };
  }
  return {
    ok: true,
    data: {
      centralSubject,
      keyPoints,
      short,
      detailed,
      takeaways,
      chapters
    }
  };
}
async function handleSummarizeTranscriptRequest(request, config) {
  if (request.method !== "POST") {
    return errorResponse("METHOD_NOT_ALLOWED", "Only POST requests are allowed.", 405);
  }
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_SUMMARIZE_BODY_BYTES) {
      return errorResponse(
        "PAYLOAD_TOO_LARGE",
        `Request exceeds maximum supported size. Please keep transcripts under ${MAX_TRANSCRIPT_CHARS.toLocaleString()} characters.`,
        413
      );
    }
  }
  let rawBodyText;
  try {
    rawBodyText = await request.text();
  } catch {
    return errorResponse("INVALID_INPUT", "Unable to read request body.", 400);
  }
  if (rawBodyText.length > MAX_SUMMARIZE_BODY_BYTES) {
    return errorResponse(
      "PAYLOAD_TOO_LARGE",
      `Request exceeds maximum supported size. Please keep transcripts under ${MAX_TRANSCRIPT_CHARS.toLocaleString()} characters.`,
      413
    );
  }
  let rawJson;
  try {
    rawJson = JSON.parse(rawBodyText);
  } catch {
    return errorResponse("INVALID_INPUT", "Request body must be valid JSON.", 400);
  }
  if (!rawJson || typeof rawJson !== "object" || Array.isArray(rawJson)) {
    return errorResponse("INVALID_INPUT", "Invalid request body.", 400);
  }
  const body = rawJson;
  const transcript = typeof body.transcript === "string" ? body.transcript.replace(/\r\n/g, "\n").trim() : "";
  const regenerate = body.regenerate === true;
  if (transcript.length < MIN_TRANSCRIPT_CHARS) {
    return errorResponse(
      "INVALID_INPUT",
      `Please paste a transcript of at least ${MIN_TRANSCRIPT_CHARS} characters before summarizing.`,
      400
    );
  }
  if (transcript.length > MAX_TRANSCRIPT_CHARS) {
    return errorResponse(
      "TRANSCRIPT_TOO_LONG",
      `This transcript is ${transcript.length.toLocaleString()} characters, which exceeds the ${MAX_TRANSCRIPT_CHARS.toLocaleString()}-character limit. Please split it into smaller sections\u2014VidForge does not silently truncate your transcript.`,
      413
    );
  }
  const allowedTimestamps = extractTranscriptTimestamps(transcript);
  const hasTimestamps = allowedTimestamps.size > 0;
  const chunks = chunkTranscript(transcript, CHUNK_TARGET_CHARS);
  if (chunks.length > MAX_CHUNKS) {
    return errorResponse(
      "TRANSCRIPT_TOO_LONG",
      `This transcript requires ${chunks.length} sections, which exceeds the maximum of ${MAX_CHUNKS} sections per request. Please split it into smaller parts.`,
      413
    );
  }
  let usedProvider = "gemini";
  let usedModel = GEMINI_MODEL;
  let usedFallback = false;
  if (chunks.length === 1) {
    const systemInstruction = buildFinalSystemInstruction(hasTimestamps, false);
    const userPrompt = [
      `Transcript length: ${transcript.length} characters`,
      `Contains timestamps: ${hasTimestamps ? "Yes (use ONLY exact timestamps present below)" : "No (set all chapter timestamps to null)"}`,
      regenerate ? `Regeneration requested (variation: ${Date.now()}-${Math.random().toString(36).slice(2, 6)}). Express the summary freshly while remaining 100% faithful to the transcript.` : "",
      "TRANSCRIPT:",
      transcript
    ].filter(Boolean).join("\n\n");
    const outcome = await executeWithAiFailover({
      label: "summarize",
      geminiApiKey: config.geminiApiKey,
      groqApiKey: config.groqApiKey,
      systemInstruction,
      userPrompt,
      geminiSchema: FINAL_SUMMARY_SCHEMA,
      geminiMaxOutputTokens: 4096,
      groqMaxTokens: 3200,
      groqTemperature: regenerate ? 0.5 : 0.3,
      regenerate,
      timeoutMs: DEFAULT_PROVIDER_TIMEOUT_MS,
      validate: (raw) => validateFinalSummary(raw, allowedTimestamps, hasTimestamps),
      callGeminiOverride: config._testOverrides?.callGemini,
      callGroqOverride: config._testOverrides?.callGroq
    });
    if (!outcome.ok) {
      return errorResponse(outcome.code, outcome.message, outcome.status);
    }
    return jsonResponse(
      {
        ...outcome.result.data,
        timestampsAvailable: hasTimestamps,
        chunked: false,
        chunksProcessed: 1,
        provider: outcome.result.provider,
        model: outcome.result.model,
        fallbackUsed: outcome.result.fallbackUsed
      },
      200
    );
  }
  const chunkDigests = [];
  for (let i = 0; i < chunks.length; i++) {
    const chunkText = chunks[i];
    const chunkAllowedTs = extractTranscriptTimestamps(chunkText);
    const chunkHasTs = chunkAllowedTs.size > 0;
    const chunkSystem = buildChunkSystemInstruction(chunkHasTs);
    const chunkUser = [
      `Chunk ${i + 1} of ${chunks.length} (preserve chronological order).`,
      `Contains timestamps: ${chunkHasTs ? "Yes" : "No (set timestamp to null)"}`,
      "TRANSCRIPT CHUNK:",
      chunkText
    ].join("\n\n");
    const chunkOutcome = await executeWithAiFailover({
      label: `summarize-chunk-${i + 1}`,
      geminiApiKey: config.geminiApiKey,
      groqApiKey: config.groqApiKey,
      systemInstruction: chunkSystem,
      userPrompt: chunkUser,
      geminiSchema: CHUNK_DIGEST_SCHEMA,
      geminiMaxOutputTokens: 2048,
      groqMaxTokens: 1600,
      groqTemperature: 0.2,
      regenerate: false,
      timeoutMs: DEFAULT_PROVIDER_TIMEOUT_MS,
      validate: (raw) => validateChunkDigest(raw, chunkAllowedTs),
      callGeminiOverride: config._testOverrides?.callGemini,
      callGroqOverride: config._testOverrides?.callGroq
    });
    if (!chunkOutcome.ok) {
      return errorResponse(chunkOutcome.code, chunkOutcome.message, chunkOutcome.status);
    }
    chunkDigests.push(chunkOutcome.result.data);
    if (chunkOutcome.result.fallbackUsed) {
      usedFallback = true;
      usedProvider = chunkOutcome.result.provider;
      usedModel = chunkOutcome.result.model;
    } else if (!usedFallback) {
      usedProvider = chunkOutcome.result.provider;
      usedModel = chunkOutcome.result.model;
    }
  }
  const combinedDigests = chunkDigests.map((d, idx) => {
    const markerLines = d.markers.map((m) => `- ${m.timestamp ?? "NO_TS"} | ${m.label}: ${m.summary}`).join("\n");
    return [
      `=== PART ${idx + 1} OF ${chunkDigests.length}: ${d.sectionFocus} ===`,
      "Key facts & points:\n" + d.factsAndPoints.map((p) => `- ${p}`).join("\n"),
      d.takeaways.length > 0 ? "Takeaways:\n" + d.takeaways.map((t) => `- ${t}`).join("\n") : "",
      markerLines ? "Section markers:\n" + markerLines : ""
    ].filter(Boolean).join("\n");
  }).join("\n\n");
  const synthSystem = buildFinalSystemInstruction(hasTimestamps, true);
  const synthUser = [
    `The original transcript was split into ${chunks.length} ordered parts (${transcript.length} total characters). Synthesize all parts into one coherent, non-repetitive final summary covering the entire transcript.`,
    `Contains timestamps: ${hasTimestamps ? "Yes (use ONLY exact timestamps from the section markers below)" : "No (set all chapter timestamps to null)"}`,
    regenerate ? `Regeneration requested (variation: ${Date.now()}-${Math.random().toString(36).slice(2, 6)}). Express the final summary freshly while keeping every fact faithful.` : "",
    "ORDERED SECTION DIGESTS:",
    combinedDigests
  ].filter(Boolean).join("\n\n");
  const finalOutcome = await executeWithAiFailover({
    label: "summarize-synth",
    geminiApiKey: config.geminiApiKey,
    groqApiKey: config.groqApiKey,
    systemInstruction: synthSystem,
    userPrompt: synthUser,
    geminiSchema: FINAL_SUMMARY_SCHEMA,
    geminiMaxOutputTokens: 4096,
    groqMaxTokens: 3200,
    groqTemperature: regenerate ? 0.5 : 0.3,
    regenerate,
    timeoutMs: DEFAULT_PROVIDER_TIMEOUT_MS,
    validate: (raw) => validateFinalSummary(raw, allowedTimestamps, hasTimestamps),
    callGeminiOverride: config._testOverrides?.callGemini,
    callGroqOverride: config._testOverrides?.callGroq
  });
  if (!finalOutcome.ok) {
    return errorResponse(finalOutcome.code, finalOutcome.message, finalOutcome.status);
  }
  if (finalOutcome.result.fallbackUsed) {
    usedFallback = true;
    usedProvider = finalOutcome.result.provider;
    usedModel = finalOutcome.result.model;
  } else if (!usedFallback) {
    usedProvider = finalOutcome.result.provider;
    usedModel = finalOutcome.result.model;
  }
  return jsonResponse(
    {
      ...finalOutcome.result.data,
      timestampsAvailable: hasTimestamps,
      chunked: true,
      chunksProcessed: chunks.length,
      provider: usedProvider,
      model: usedModel,
      fallbackUsed: usedFallback
    },
    200
  );
}
export {
  CHUNK_TARGET_CHARS,
  GEMINI_MODEL,
  GROQ_MODEL,
  MAX_CHUNKS,
  MAX_SUMMARIZE_BODY_BYTES,
  MAX_TRANSCRIPT_CHARS,
  MIN_TRANSCRIPT_CHARS,
  SINGLE_PASS_MAX_CHARS,
  chunkTranscript,
  extractTranscriptTimestamps,
  handleSummarizeTranscriptRequest,
  validateFinalSummary
};
