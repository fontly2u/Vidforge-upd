import { GoogleGenAI } from '@google/genai';
import { jsonResponse, verifyAdminRequest } from './firebaseAuthVerify.ts';

const DEFAULT_GROWTH_MODEL = 'gemini-helium';

function createAiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function parseJsonSafe<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    return fallback;
  }
}

function extractUrlCitations(interaction: {
  steps?: Array<{
    type?: string;
    annotations?: Array<{ type?: string; url?: string; title?: string }>;
    content?: Array<{
      type?: string;
      annotations?: Array<{ type?: string; url?: string; title?: string }>;
    }>;
  }>;
}): Array<{ title: string; url: string; sourceType: string; retrievedAt: string }> {
  const seen = new Set<string>();
  const out: Array<{ title: string; url: string; sourceType: string; retrievedAt: string }> = [];
  const retrievedAt = new Date().toISOString();

  const collect = (ann?: Array<{ type?: string; url?: string; title?: string }>) => {
    if (!ann) return;
    for (const a of ann) {
      if (a.url && /^https?:\/\//i.test(a.url) && !seen.has(a.url)) {
        seen.add(a.url);
        out.push({
          title: (a.title || a.url).slice(0, 200),
          url: a.url.slice(0, 800),
          sourceType: 'google_search_grounding',
          retrievedAt,
        });
      }
    }
  };

  for (const step of interaction.steps || []) {
    collect(step.annotations);
    for (const block of step.content || []) {
      collect(block.annotations);
    }
  }
  return out.slice(0, 15);
}

export type GrowthAiAction =
  | 'discover_topics'
  | 'research_topic'
  | 'generate_outline'
  | 'generate_article'
  | 'audit_article';

export async function handleGrowthAiRequest(
  request: Request,
  env: Record<string, string | undefined>
): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ error: { code: 'METHOD_NOT_ALLOWED', message: 'POST required.' } }, 405);
  }

  const authCheck = await verifyAdminRequest(request.headers.get('authorization'), env);
  if (!authCheck.ok) {
    return jsonResponse({ error: { code: authCheck.code, message: authCheck.message } }, authCheck.status);
  }

  const apiKey = (env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return jsonResponse(
      {
        error: {
          code: 'MISSING_GEMINI_KEY',
          message: 'GEMINI_API_KEY is not configured on the server.',
        },
      },
      503
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: { code: 'INVALID_JSON', message: 'Invalid JSON request body.' } }, 400);
  }

  const action = String(body.action || '') as GrowthAiAction;
  const ai = createAiClient(apiKey);

  try {
    if (action === 'discover_topics') {
      const cluster = String(body.clusterKey || 'general').slice(0, 20);
      const existingTitles = Array.isArray(body.existingTitles)
        ? body.existingTitles.slice(0, 50).map((t) => String(t).slice(0, 160))
        : [];
      const focusNote = String(body.focusNote || '').slice(0, 300);

      const prompt = `You are a practical YouTube creator SEO strategist helping VidForge discover genuinely useful blog article opportunities.
VidForge offers 5 free browser tools:
1. Transcript Generator (TXT, SRT, VTT exports with timestamps)
2. Thumbnail Downloader (verified 1280x720 MaxRes, SD, HQ, MQ)
3. Tags Extractor & 500-char Generator
4. Title & Description Generator (10 angles)
5. Transcript Summarizer (5 modes up to 48,000 chars)

Focus cluster: ${cluster} (A=YouTube Transcripts, B=YouTube Thumbnails, C=YouTube SEO, D=Content Repurposing, E=Creator Productivity, general=all)
Additional focus: ${focusNote || 'Practical beginner-to-intermediate creator problems'}

EXISTING TOPICS TO AVOID DUPLICATING (never suggest exact or near-identical overlaps):
${existingTitles.length ? existingTitles.map((t) => `- ${t}`).join('\n') : '(none yet)'}

CRITICAL RULES:
- Return 6 genuinely distinct, high-utility topic opportunities.
- NEVER invent numeric search volume or keyword difficulty figures.
- Label demand evidence honestly as qualitative search-intent reasoning (AI-estimated, not measured GSC data).
- Map each topic to the most relevant VidForge toolId (transcript-generator, thumbnail-downloader, tags-extractor, title-description, transcript-summarizer).`;

      const interaction = await ai.interactions.create({
        model: DEFAULT_GROWTH_MODEL,
        input: prompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              topics: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    topic: { type: 'string' },
                    suggestedTitle: { type: 'string' },
                    primaryKeyword: { type: 'string' },
                    secondaryKeywords: { type: 'array', items: { type: 'string' } },
                    relatedQuestions: { type: 'array', items: { type: 'string' } },
                    searchIntent: { type: 'string' },
                    targetAudience: { type: 'string' },
                    whyItMatters: { type: 'string' },
                    relevantToolId: { type: 'string' },
                    articleType: { type: 'string' },
                    clusterKey: { type: 'string' },
                    contentGaps: { type: 'string' },
                    demandEvidence: { type: 'string' },
                    confidenceLevel: { type: 'string' },
                  },
                  required: ['topic', 'suggestedTitle', 'primaryKeyword', 'searchIntent', 'relevantToolId'],
                },
              },
            },
            required: ['topics'],
          },
        },
      });

      const parsed = parseJsonSafe<{ topics?: unknown[] }>(interaction.output_text, { topics: [] });
      return jsonResponse({
        ok: true,
        action,
        isMeasuredData: false,
        dataSource: 'gemini_ai_estimate',
        topics: Array.isArray(parsed.topics) ? parsed.topics.slice(0, 10) : [],
      });
    }

    if (action === 'research_topic') {
      const topic = String(body.topic || '').trim().slice(0, 240);
      const primaryKeyword = String(body.primaryKeyword || '').trim().slice(0, 120);
      if (!topic) {
        return jsonResponse({ error: { code: 'INVALID_INPUT', message: 'Topic is required.' } }, 400);
      }

      let groundedSources: Array<{ title: string; url: string; sourceType: string; retrievedAt: string }> = [];
      let researchStatus: 'grounded' | 'incomplete_no_live_grounding' = 'incomplete_no_live_grounding';
      let researchText = '';

      try {
        const grounded = await ai.interactions.create({
          model: DEFAULT_GROWTH_MODEL,
          input: `Research the topic "${topic}" (primary keyword: "${primaryKeyword || topic}") for a practical YouTube creator guide on VidForge.
Prefer primary/official documentation (such as YouTube Help / Google documentation) when citing facts.
Separately list:
1. Search intent summary
2. Verified facts (only facts grounded in search results)
3. Assumptions or details that still need human verification
4. Conflicting or outdated information to watch for
5. Missing gaps competitors often fail to cover
Never fabricate URLs or sources.`,
          tools: [{ type: 'google_search' }],
          store: false,
        });
        groundedSources = extractUrlCitations(
          grounded as Parameters<typeof extractUrlCitations>[0]
        );
        researchText = grounded.output_text || '';
        if (groundedSources.length > 0) {
          researchStatus = 'grounded';
        }
      } catch {
        // Fall back honestly without fabricating citations
        const plain = await ai.interactions.create({
          model: DEFAULT_GROWTH_MODEL,
          input: `Draft an honest research checklist (without inventing external URLs or citations) for the topic "${topic}" (keyword: "${primaryKeyword || topic}").
List search intent, key facts to verify against official YouTube docs, assumptions to double-check, and content gaps.`,
          store: false,
        });
        researchText = plain.output_text || '';
        researchStatus = 'incomplete_no_live_grounding';
      }

      const structured = await ai.interactions.create({
        model: DEFAULT_GROWTH_MODEL,
        input: `Convert these research notes into structured JSON. Do NOT add any URLs or citations not already in the notes.\n\nNOTES:\n${researchText.slice(0, 12000)}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              searchIntentSummary: { type: 'string' },
              verifiedFacts: { type: 'array', items: { type: 'string' } },
              assumptionsToVerify: { type: 'array', items: { type: 'string' } },
              conflictingInfo: { type: 'array', items: { type: 'string' } },
              missingInfo: { type: 'array', items: { type: 'string' } },
              outdatedNotes: { type: 'array', items: { type: 'string' } },
            },
            required: ['searchIntentSummary', 'verifiedFacts', 'assumptionsToVerify', 'missingInfo'],
          },
        },
      });

      const parsed = parseJsonSafe<Record<string, unknown>>(structured.output_text, {});
      return jsonResponse({
        ok: true,
        action,
        researchStatus,
        sources: groundedSources,
        ...parsed,
        notice:
          researchStatus === 'grounded'
            ? `Collected ${groundedSources.length} web grounding source(s). Verify dates and claims before publication.`
            : 'Live search grounding returned no verifiable external citations. Research is marked incomplete — attach verified primary URLs before publishing.',
      });
    }

    if (action === 'generate_outline') {
      const topic = String(body.topic || '').trim().slice(0, 240);
      const primaryKeyword = String(body.primaryKeyword || '').trim().slice(0, 120);
      const searchIntent = String(body.searchIntent || 'tutorial').slice(0, 40);
      const researchNotes = String(body.researchSummary || '').slice(0, 3000);
      if (!topic) {
        return jsonResponse({ error: { code: 'INVALID_INPUT', message: 'Topic is required.' } }, 400);
      }

      const interaction = await ai.interactions.create({
        model: DEFAULT_GROWTH_MODEL,
        input: `Create a practical, non-formulaic article outline for VidForge.
Topic: ${topic}
Primary keyword: ${primaryKeyword || topic}
Search intent: ${searchIntent}
Research context: ${researchNotes || 'None provided'}

Tailor the sections to the topic (direct answer, steps, examples, common mistakes, limitations, troubleshooting, FAQs only where truly useful, and relevant VidForge tool CTA). Avoid generic fluff or padding.`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              suggestedTitle: { type: 'string' },
              angle: { type: 'string' },
              sections: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    heading: { type: 'string' },
                    goal: { type: 'string' },
                    bullets: { type: 'array', items: { type: 'string' } },
                  },
                  required: ['heading', 'goal'],
                },
              },
              faqQuestions: { type: 'array', items: { type: 'string' } },
            },
            required: ['suggestedTitle', 'sections'],
          },
        },
      });

      const parsed = parseJsonSafe<Record<string, unknown>>(interaction.output_text, {});
      return jsonResponse({ ok: true, action, outline: parsed });
    }

    if (action === 'generate_article') {
      const topic = String(body.topic || '').trim().slice(0, 240);
      const title = String(body.title || topic).trim().slice(0, 200);
      const primaryKeyword = String(body.primaryKeyword || '').trim().slice(0, 120);
      const outlineText = String(body.outlineText || '').slice(0, 4000);
      const researchSummary = String(body.researchSummary || '').slice(0, 4000);
      const toolId = String(body.relevantToolId || '').slice(0, 60);
      if (!topic) {
        return jsonResponse({ error: { code: 'INVALID_INPUT', message: 'Topic is required.' } }, 400);
      }

      const interaction = await ai.interactions.create({
        model: DEFAULT_GROWTH_MODEL,
        input: `Write a genuinely helpful, original, people-first article in clean Markdown for VidForge (https://vidforgehq.netlify.app/).
Title: ${title}
Primary keyword: ${primaryKeyword || topic}
Target VidForge tool to link naturally when appropriate: ${toolId || 'auto'} (paths: /tools/transcript-generator/, /tools/thumbnail-downloader/, /tools/tags-extractor/, /tools/title-description-generator/, /tools/transcript-summarizer/)
Outline:\n${outlineText || '(choose the clearest structure for the topic)'}
Research context:\n${researchSummary || '(do NOT fabricate statistics, dates, or external URLs)'}

STRICT ACCURACY RULES:
- Accurate VidForge capabilities only: Transcript Generator (TXT, SRT, VTT with [mm:ss] timestamps), Thumbnail Downloader (verified 1280x720 MaxRes, SD, HQ, MQ — never claim 1080p), Tags Extractor & 500-char Generator, Title & Description Generator (10 angles), Transcript Summarizer (5 modes up to 48,000 chars).
- Do NOT fabricate fake statistics, studies, external citations, or guaranteed YouTube ranking claims.
- Include honest limitations and practical troubleshooting.
- Use H2/H3 headings (never H1 in body markdown).
- Return structured JSON with excerpt, contentMarkdown, seoTitle, metaDescription, suggestedSlug, faqs, internalLinks.`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              suggestedSlug: { type: 'string' },
              excerpt: { type: 'string' },
              seoTitle: { type: 'string' },
              metaDescription: { type: 'string' },
              contentMarkdown: { type: 'string' },
              faqs: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    question: { type: 'string' },
                    answer: { type: 'string' },
                  },
                  required: ['question', 'answer'],
                },
              },
              internalLinkSuggestions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    url: { type: 'string' },
                    anchorText: { type: 'string' },
                    reason: { type: 'string' },
                  },
                  required: ['url', 'anchorText', 'reason'],
                },
              },
            },
            required: ['title', 'suggestedSlug', 'excerpt', 'seoTitle', 'metaDescription', 'contentMarkdown'],
          },
        },
      });

      const parsed = parseJsonSafe<Record<string, unknown>>(interaction.output_text, {});
      return jsonResponse({
        ok: true,
        action,
        draft: parsed,
        notice: 'AI-generated draft created. Mandatory human review and duplicate check required before approval or publishing.',
      });
    }

    if (action === 'audit_article') {
      const title = String(body.title || '').slice(0, 200);
      const seoTitle = String(body.seoTitle || '').slice(0, 120);
      const metaDescription = String(body.metaDescription || '').slice(0, 320);
      const contentMarkdown = String(body.contentMarkdown || '').slice(0, 40000);
      const sourcesCount = Number(body.sourcesCount || 0);

      if (!contentMarkdown.trim()) {
        return jsonResponse({ error: { code: 'INVALID_INPUT', message: 'Article content is required for audit.' } }, 400);
      }

      const interaction = await ai.interactions.create({
        model: DEFAULT_GROWTH_MODEL,
        input: `Audit this VidForge draft article critically for editorial quality, factual discipline, search intent satisfaction, SEO metadata, internal linking, repetition, outdated claims, and over-optimization.
Title: ${title}
SEO Title: ${seoTitle}
Meta Description: ${metaDescription}
Attached Verified Sources Count: ${sourcesCount}
Article Markdown:
${contentMarkdown}

Be honest and specific. Do NOT claim the article is guaranteed plagiarism-free or 100% factually accurate.`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              overallAssessment: { type: 'string' },
              readinessBand: { type: 'string', enum: ['needs_work', 'review_required', 'ready_for_human_approval'] },
              issues: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    severity: { type: 'string', enum: ['low', 'medium', 'high'] },
                    area: { type: 'string' },
                    message: { type: 'string' },
                    suggestion: { type: 'string' },
                  },
                  required: ['severity', 'area', 'message', 'suggestion'],
                },
              },
              suggestions: { type: 'array', items: { type: 'string' } },
              missingInformation: { type: 'array', items: { type: 'string' } },
              sourceWarnings: { type: 'array', items: { type: 'string' } },
            },
            required: ['overallAssessment', 'readinessBand', 'issues', 'suggestions'],
          },
        },
      });

      const parsed = parseJsonSafe<Record<string, unknown>>(interaction.output_text, {});
      return jsonResponse({
        ok: true,
        action,
        audit: {
          ...parsed,
          disclaimer:
            'AI-assisted editorial audit only. It does not prove factual completeness or plagiarism-free status; human approval remains mandatory.',
          auditedAt: new Date().toISOString(),
        },
      });
    }

    return jsonResponse({ error: { code: 'UNKNOWN_ACTION', message: `Unknown action: ${action}` } }, 400);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI workflow request failed.';
    const status = /429|RESOURCE_EXHAUSTED|quota/i.test(msg)
      ? 429
      : /403|401|API_KEY/i.test(msg)
        ? 403
        : 502;
    return jsonResponse({ error: { code: 'AI_ERROR', message: msg.slice(0, 300) } }, status);
  }
}
