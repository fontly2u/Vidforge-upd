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

// server/titleDescriptionGenerator.ts
var MAX_REQUEST_BODY_BYTES = 16384;
var GEMINI_MAX_OUTPUT_TOKENS = 4096;
var GROQ_MAX_OUTPUT_TOKENS = 3200;
var ALLOWED_STRATEGY_ANGLES = [
  "Curiosity",
  "Educational Value",
  "Problem & Solution",
  "Unexpected Discovery",
  "Strong Benefit",
  "Question-Based",
  "Comparison",
  "Practical Tutorial",
  "Storytelling",
  "Search-Focused"
];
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
var OUTPUT_JSON_SCHEMA = {
  type: "object",
  properties: {
    analysis: {
      type: "object",
      properties: {
        centralSubject: { type: "string", description: "Concise statement of what the video is fundamentally about." },
        mainMessage: { type: "string", description: "The core takeaway or thesis the viewer should remember." },
        keyValue: { type: "string", description: "The most interesting, actionable, or valuable element in the video." },
        intendedAudience: { type: "string", description: "Who this video is specifically crafted for and their context." },
        searchIntent: { type: "string", description: "What problem or query leads a viewer to search for this video." },
        clickReason: { type: "string", description: "The strongest honest reason a viewer would choose to watch this." },
        relevantKeywords: {
          type: "array",
          items: { type: "string" },
          description: "4 to 8 natural search phrases relevant to this exact video."
        },
        angle: { type: "string", description: "The emotional and informational positioning suited to the tone and subject." }
      },
      required: [
        "centralSubject",
        "mainMessage",
        "keyValue",
        "intendedAudience",
        "searchIntent",
        "clickReason",
        "relevantKeywords",
        "angle"
      ]
    },
    titles: {
      type: "array",
      description: "Exactly 10 distinct, natural, accurate YouTube title suggestions.",
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "The YouTube video title (natural casing, no clickbait, accurate)." },
          strategy: { type: "string", description: "Short strategic angle label explaining the approach." },
          explanation: { type: "string", description: "Brief 1-sentence explanation of why this angle works for this video." }
        },
        required: ["title", "strategy", "explanation"]
      }
    },
    description: {
      type: "string",
      description: "A complete, original YouTube description with engaging opening, clear explanation of what viewers will learn/experience, supporting details, naturally integrated keywords, relevant calls to action, and hashtags. Never invent timestamps, URLs, social accounts, sponsors, or unsupported claims."
    },
    hashtags: {
      type: "array",
      items: { type: "string" },
      description: "3 to 8 relevant hashtags starting with # and containing no spaces."
    }
  },
  required: ["analysis", "titles", "description", "hashtags"]
};
var TIMESTAMP_PATTERN = /(?:^|[\s\n(])\d{1,2}:\d{2}(?::\d{2})?(?=$|[\s\n),.\-–—])/;
var DESCRIPTION_TIMESTAMP_LINE_RE = /^\s*(?:\[\s*)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*\])?\s*(?:[-–—:|]|$)/m;
var URL_PATTERN = /\bhttps?:\/\/[^\s<>"{}|\\^`[\]]+/i;
function collapseText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.replace(/\r\n/g, "\n").trim().slice(0, maxLength + 1);
}
function validateInput(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, message: "Invalid JSON body. Please submit a valid video parameter object." };
  }
  const obj = raw;
  const topic = collapseText(obj.topic, 200);
  const summary = collapseText(obj.summary, 2500);
  const audience = collapseText(obj.audience, 160);
  const category = collapseText(obj.category, 80) || "Educational";
  const tone = collapseText(obj.tone, 80) || "Clear & Practical";
  const keywords = collapseText(obj.keywords, 400);
  const regenerate = obj.regenerate === true;
  if (topic.length < 3 || topic.length > 200) {
    return { ok: false, message: "Video topic must be between 3 and 200 characters." };
  }
  if (summary.length < 10 || summary.length > 2500) {
    return { ok: false, message: "Video summary must be between 10 and 2,500 characters." };
  }
  if (audience.length < 2 || audience.length > 160) {
    return { ok: false, message: "Target audience must be between 2 and 160 characters." };
  }
  if (category.length > 80) {
    return { ok: false, message: "Content category must be 80 characters or fewer." };
  }
  if (tone.length > 80) {
    return { ok: false, message: "Desired tone must be 80 characters or fewer." };
  }
  if (keywords.length > 400) {
    return { ok: false, message: "Optional keywords must be 400 characters or fewer." };
  }
  const avoidTitles = [];
  if (Array.isArray(obj.avoidTitles)) {
    for (const item of obj.avoidTitles.slice(0, 20)) {
      if (typeof item === "string") {
        const cleaned = item.trim().slice(0, 120);
        if (cleaned) avoidTitles.push(cleaned);
      }
    }
  }
  const combinedText = `${topic}
${summary}
${keywords}`;
  return {
    ok: true,
    data: {
      topic,
      summary,
      audience,
      category,
      tone,
      keywords,
      regenerate,
      avoidTitles,
      hasUserTimestamps: TIMESTAMP_PATTERN.test(summary),
      hasUserUrls: URL_PATTERN.test(combinedText)
    }
  };
}
function buildSystemInstruction(input) {
  const timestampRule = input.hasUserTimestamps ? "The user supplied actual chapter timestamps in the summary. Preserve those EXACT timestamps verbatim and format them cleanly in the description without inventing extra timestamps." : "The user did NOT supply any timestamps. You MUST NOT invent any timestamps, chapter lists, or MM:SS times anywhere in the description.";
  const urlRule = input.hasUserUrls ? "Only include external URLs that explicitly appear in the user input. Never invent new URLs." : "The user did NOT supply any URLs. You MUST NOT invent any URLs (no http://, https://, www., placeholder links, or resource download links), social media handles, sponsorships, affiliate links, or products.";
  return [
    "You are an expert YouTube editorial strategist and copywriter.",
    "Analyze the submitted video information deeply before writing anything\u2014never plug keywords into generic fill-in-the-blank title templates.",
    "",
    "CRITICAL RULES:",
    "1. Ground every claim strictly in the supplied video topic, summary, audience, category, tone, and keywords.",
    "2. Do NOT use misleading clickbait, fake urgency, exaggerated promises, ALL-CAPS shouting, or repetitive sentence openers.",
    "3. Do NOT invent CTR percentages, predicted views, performance scores, or analytics claims.",
    `4. ${timestampRule}`,
    `5. ${urlRule}`,
    "6. Never fabricate facts, statistics, quotes, sponsors, courses, presets, cheat sheets, or creator handles that are not in the user input.",
    "7. Honor the requested TONE noticeably\u2014word choice, rhythm, phrasing, and energy must clearly reflect the tone.",
    "8. Honor the TARGET AUDIENCE noticeably\u2014vocabulary, depth, framing, and examples must speak directly to that audience.",
    "9. Honor the VIDEO SUMMARY closely\u2014titles and description must reflect the specific details and takeaways provided, not generic advice about the topic.",
    "",
    "TITLE REQUIREMENTS:",
    "- Return EXACTLY 10 distinct title suggestions.",
    "- Every title must be natural, compelling, accurate, and roughly 38\u201380 characters (never exceed 100 characters).",
    "- Vary sentence structures and opening words so every title feels genuinely different.",
    `- Pick appropriate strategic angles tailored to the subject (such as: ${ALLOWED_STRATEGY_ANGLES.join(", ")}). Only use angles that fit the actual video\u2014do not force mismatched angles.`,
    '- Your `strategy` label must accurately match the title you actually wrote (e.g., only use "Question-Based" if the title ends with a question mark, only use "Comparison" if it contrasts two approaches, only use "Storytelling" if it frames a narrative).',
    "- Provide a short, honest 1-sentence explanation of the strategy behind each title.",
    "",
    "DESCRIPTION REQUIREMENTS:",
    "- Write a complete, original, ready-to-paste YouTube description.",
    "- Include: (1) an engaging opening hook, (2) clear explanation of what viewers will learn or experience based on the summary, (3) supporting context/details directly supported by the input, (4) naturally woven search keywords (no keyword stuffing), (5) relevant audience-appropriate call to action (e.g., thoughtful comment question / subscribe note), and (6) 3\u20138 relevant hashtags at the end.",
    "- Keep hashtags concise, relevant, and prefixed with # (no spaces inside a hashtag).",
    "",
    "Return ONLY a single valid JSON object matching this EXACT structure and camelCase key names (do not wrap in markdown fences or add commentary):",
    "{",
    '  "analysis": {',
    '    "centralSubject": "string",',
    '    "mainMessage": "string",',
    '    "keyValue": "string",',
    '    "intendedAudience": "string",',
    '    "searchIntent": "string",',
    '    "clickReason": "string",',
    '    "relevantKeywords": ["string", "string"],',
    '    "angle": "string"',
    "  },",
    '  "titles": [',
    '    { "title": "string", "strategy": "string", "explanation": "string" }',
    "  ],",
    '  "description": "string",',
    '  "hashtags": ["#TagOne", "#TagTwo", "#TagThree"]',
    "}",
    'IMPORTANT: The "titles" array MUST contain EXACTLY 10 objects, all with distinct titles. The "hashtags" array MUST contain 3 to 8 alphanumeric hashtags starting with #.'
  ].join("\n");
}
function buildUserPrompt(input) {
  const parts = [
    `Video topic: ${input.topic}`,
    `Video summary / key takeaways:
${input.summary}`,
    `Target audience: ${input.audience}`,
    `Content category: ${input.category}`,
    `Desired tone: ${input.tone}`,
    `Optional keywords: ${input.keywords || "(none specified \u2014 derive natural keywords from the topic and summary)"}`,
    `User supplied timestamps: ${input.hasUserTimestamps ? "Yes \u2014 preserve exact provided timestamps only." : "No \u2014 include ZERO timestamps."}`
  ];
  if (input.regenerate) {
    parts.push(
      `Regeneration requested (variation token: ${Date.now()}-${Math.random().toString(36).slice(2, 7)}). Produce fresh, meaningfully different title angles and a newly written description.`
    );
  }
  if (input.avoidTitles.length > 0) {
    parts.push(
      "Do NOT repeat or closely paraphrase any of these previously generated titles:\n" + input.avoidTitles.map((t) => `- ${t}`).join("\n")
    );
  }
  parts.push(
    "Now analyze the video first (fill `analysis`), then generate EXACTLY 10 distinct titles (`titles`), one complete grounded `description`, and 3\u20138 `hashtags`."
  );
  return parts.join("\n\n");
}
function normalizeForUniqueness(title) {
  return title.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}
function asCleanString(value, maxLen) {
  if (typeof value !== "string") return "";
  return value.replace(/\r\n/g, "\n").trim().slice(0, maxLen);
}
function validateAndNormalizeOutput(rawText, input) {
  if (!rawText || typeof rawText !== "string") {
    return { ok: false, reason: "Empty model output." };
  }
  let parsed;
  try {
    parsed = JSON.parse(stripJsonFences(rawText));
  } catch {
    return { ok: false, reason: "Model output was not valid JSON." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "Model output root must be a JSON object." };
  }
  const root = parsed;
  const rawAnalysis = root.analysis;
  if (!rawAnalysis || typeof rawAnalysis !== "object" || Array.isArray(rawAnalysis)) {
    return { ok: false, reason: "Missing content analysis object." };
  }
  const a = rawAnalysis;
  const analysis = {
    centralSubject: asCleanString(a.centralSubject, 400),
    mainMessage: asCleanString(a.mainMessage, 500),
    keyValue: asCleanString(a.keyValue, 500),
    intendedAudience: asCleanString(a.intendedAudience, 300),
    searchIntent: asCleanString(a.searchIntent, 400),
    clickReason: asCleanString(a.clickReason, 400),
    relevantKeywords: Array.isArray(a.relevantKeywords) ? Array.from(
      new Set(
        a.relevantKeywords.map((k) => asCleanString(k, 80)).filter((k) => k.length > 0)
      )
    ).slice(0, 12) : [],
    angle: asCleanString(a.angle, 300)
  };
  if (!analysis.centralSubject || !analysis.mainMessage || !analysis.intendedAudience || !analysis.searchIntent || !analysis.angle) {
    return { ok: false, reason: "Content analysis is missing required fields." };
  }
  if (!Array.isArray(root.titles) || root.titles.length !== 10) {
    return {
      ok: false,
      reason: `Expected exactly 10 title suggestions, received ${Array.isArray(root.titles) ? root.titles.length : 0}.`
    };
  }
  const seenNormalized = /* @__PURE__ */ new Set();
  const titles = [];
  for (const entry of root.titles) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return { ok: false, reason: "Title entry must be an object." };
    }
    const t = entry;
    const title = asCleanString(t.title, 120);
    const strategy = asCleanString(t.strategy, 60);
    const explanation = asCleanString(t.explanation, 320);
    if (!title || title.length < 5) {
      return { ok: false, reason: "One or more title suggestions are empty or too short." };
    }
    if (!strategy) {
      return { ok: false, reason: "One or more title suggestions are missing a strategy label." };
    }
    if (!explanation || explanation.length < 8) {
      return { ok: false, reason: "One or more title suggestions are missing a strategy explanation." };
    }
    if (/\b\d{1,3}(?:\.\d+)?%\s*ctr\b/i.test(title) || /\bctr(?:\s+score)?\s*[:=]?\s*\d{1,3}%/i.test(explanation)) {
      return { ok: false, reason: "Model output included an unsupported CTR percentage." };
    }
    const norm = normalizeForUniqueness(title);
    if (!norm || seenNormalized.has(norm)) {
      return { ok: false, reason: "Duplicate title suggestion detected." };
    }
    seenNormalized.add(norm);
    titles.push({ title, strategy, explanation });
  }
  const description = asCleanString(root.description, 4500);
  if (!description || description.length < 80) {
    return { ok: false, reason: "Description is missing or too short." };
  }
  if (!input.hasUserTimestamps && DESCRIPTION_TIMESTAMP_LINE_RE.test(description)) {
    return { ok: false, reason: "Model invented timestamps when none were supplied." };
  }
  if (!input.hasUserUrls && URL_PATTERN.test(description)) {
    return { ok: false, reason: "Model invented external URLs when none were supplied." };
  }
  if (!Array.isArray(root.hashtags)) {
    return { ok: false, reason: "Hashtags must be an array." };
  }
  const normalizedHashtags = [];
  const seenTags = /* @__PURE__ */ new Set();
  for (const rawTag of root.hashtags) {
    const cleaned = asCleanString(rawTag, 60).replace(/\s+/g, "");
    if (!cleaned) continue;
    const withHash = cleaned.startsWith("#") ? cleaned : `#${cleaned}`;
    if (!/^#[A-Za-z0-9_]{2,50}$/.test(withHash)) continue;
    const key = withHash.toLowerCase();
    if (!seenTags.has(key)) {
      seenTags.add(key);
      normalizedHashtags.push(withHash);
    }
  }
  if (normalizedHashtags.length < 2) {
    return { ok: false, reason: "Model output did not include enough valid hashtags." };
  }
  return {
    ok: true,
    data: {
      analysis,
      titles,
      description,
      hashtags: normalizedHashtags.slice(0, 8)
    }
  };
}
async function handleTitleDescriptionRequest(request, config) {
  if (request.method !== "POST") {
    return errorResponse("METHOD_NOT_ALLOWED", "Only POST requests are allowed.", 405);
  }
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BODY_BYTES) {
      return errorResponse("PAYLOAD_TOO_LARGE", "Request body is too large.", 413);
    }
  }
  let rawBodyText;
  try {
    rawBodyText = await request.text();
  } catch {
    return errorResponse("INVALID_INPUT", "Unable to read request body.", 400);
  }
  if (rawBodyText.length > MAX_REQUEST_BODY_BYTES) {
    return errorResponse("PAYLOAD_TOO_LARGE", "Request body is too large.", 413);
  }
  let rawJson;
  try {
    rawJson = JSON.parse(rawBodyText);
  } catch {
    return errorResponse("INVALID_INPUT", "Request body must be valid JSON.", 400);
  }
  const validated = validateInput(rawJson);
  if (!validated.ok) {
    return errorResponse("INVALID_INPUT", validated.message, 400);
  }
  const input = validated.data;
  const systemInstruction = buildSystemInstruction(input);
  const userPrompt = buildUserPrompt(input);
  const outcome = await executeWithAiFailover({
    label: "title-desc",
    geminiApiKey: config.geminiApiKey,
    groqApiKey: config.groqApiKey,
    systemInstruction,
    userPrompt,
    geminiSchema: OUTPUT_JSON_SCHEMA,
    geminiMaxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS,
    groqMaxTokens: GROQ_MAX_OUTPUT_TOKENS,
    groqTemperature: input.regenerate ? 0.85 : 0.65,
    regenerate: input.regenerate,
    timeoutMs: DEFAULT_PROVIDER_TIMEOUT_MS,
    validate: (rawOutput) => validateAndNormalizeOutput(rawOutput, input),
    callGeminiOverride: config._testOverrides?.callGemini ? (sys, usr, key) => config._testOverrides.callGemini(input, sys, usr, key) : void 0,
    callGroqOverride: config._testOverrides?.callGroq ? (sys, usr, key) => config._testOverrides.callGroq(input, sys, usr, key) : void 0
  });
  if (!outcome.ok) {
    return errorResponse(outcome.code, outcome.message, outcome.status);
  }
  return jsonResponse(
    {
      ...outcome.result.data,
      provider: outcome.result.provider,
      model: outcome.result.model,
      fallbackUsed: outcome.result.fallbackUsed
    },
    200
  );
}
export {
  ALLOWED_STRATEGY_ANGLES,
  GEMINI_MODEL,
  GROQ_MODEL,
  handleTitleDescriptionRequest,
  validateAndNormalizeOutput,
  validateInput
};
