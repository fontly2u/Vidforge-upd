import { IntegrationStatusItem, QualityAuditResult, ResearchSourceItem } from '../../data/cmsTypes.ts';

export interface GrowthDiagnosticsResult {
  checkedAt: string;
  siteUrl: string;
  checks: Array<{
    name: string;
    url: string;
    ok: boolean;
    httpStatus: number | null;
    detail: string;
  }>;
}

export interface DiscoveredTopicSuggestion {
  topic: string;
  suggestedTitle: string;
  primaryKeyword: string;
  secondaryKeywords: string[];
  relatedQuestions: string[];
  searchIntent: 'informational' | 'tutorial' | 'comparison' | 'troubleshooting' | 'navigational' | 'commercial';
  targetAudience: string;
  whyItMatters: string;
  relevantToolId: string;
  articleType: string;
  clusterKey: 'A' | 'B' | 'C' | 'D' | 'E' | 'general';
  competingContent: string;
  contentGaps: string;
  demandEvidence: string;
  vidforgeRelevance: number;
  intentClarity: number;
  rankingOpportunity: number;
  competitionFeasibility: number;
  toolConversionPotential: number;
  isSeasonal: boolean;
  confidenceLevel: 'low' | 'medium' | 'high';
  recommendedAction: string;
}

export interface TopicResearchPayload {
  searchIntentSummary: string;
  researchStatus: 'grounded' | 'incomplete_no_live_grounding';
  verifiedFacts: string[];
  assumptionsToVerify: string[];
  conflictingInfo: string[];
  missingInfo: string[];
  outdatedNotes: string[];
  sources: ResearchSourceItem[];
}

export interface GeneratedOutlinePayload {
  recommendedTitle: string;
  recommendedSlug: string;
  primaryKeyword: string;
  secondaryKeywords: string[];
  directAnswerAngle: string;
  sections: Array<{ heading: string; keyPoints: string[]; targetPurpose: string }>;
  suggestedFaqs: string[];
  internalLinkTargets: string[];
  differentiationNote: string;
}

export interface GeneratedArticlePayload {
  title: string;
  slug: string;
  excerpt: string;
  seoTitle: string;
  metaDescription: string;
  primaryKeyword: string;
  secondaryKeywords: string[];
  contentMarkdown: string;
  faqs: Array<{ question: string; answer: string }>;
  featuredImageAlt: string;
  suggestedRelatedToolIds: string[];
  notesForEditor: string[];
}

async function parseApiJson<T>(res: Response): Promise<T> {
  const data = (await res.json()) as T & { error?: { message?: string; code?: string } };
  if (!res.ok) {
    throw new Error(data?.error?.message || `Request failed with status ${res.status}`);
  }
  return data;
}

export async function callGrowthAi<T>(
  idToken: string,
  payload: Record<string, unknown>
): Promise<T> {
  const res = await fetch('/api/admin/growth-ai', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  return parseApiJson<T>(res);
}

export async function fetchIntegrationStatus(
  idToken: string
): Promise<{ integrations: IntegrationStatusItem[] }> {
  const res = await fetch('/api/admin/integrations?action=status', {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  return parseApiJson<{ integrations: IntegrationStatusItem[] }>(res);
}

export async function callIntegrationAction<T>(
  idToken: string,
  action: 'gsc_performance' | 'gsc_submit_sitemap' | 'gsc_inspect_url',
  body?: Record<string, unknown>
): Promise<T> {
  const res = await fetch(`/api/admin/integrations?action=${encodeURIComponent(action)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(body || {}),
  });
  return parseApiJson<T>(res);
}

export async function runLiveDiagnostics(
  idToken: string,
  articleSlug?: string
): Promise<GrowthDiagnosticsResult> {
  const qs = articleSlug ? `?slug=${encodeURIComponent(articleSlug)}` : '';
  const res = await fetch(`/api/admin/diagnostics${qs}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  return parseApiJson<GrowthDiagnosticsResult>(res);
}

export type AuditResponse = { audit: QualityAuditResult };
