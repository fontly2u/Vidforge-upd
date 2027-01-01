import { ToolId } from '../types/index.ts';

export type ClusterKey = 'A' | 'B' | 'C' | 'D' | 'E' | 'general';

export const CONTENT_CLUSTERS: Record<
  ClusterKey,
  { key: ClusterKey; label: string; description: string; primaryToolId: ToolId | null }
> = {
  A: {
    key: 'A',
    label: 'Cluster A — YouTube Transcripts',
    description: 'Transcript extraction, TXT/SRT/VTT exports, caption search, and accessibility workflows.',
    primaryToolId: 'transcript-generator',
  },
  B: {
    key: 'B',
    label: 'Cluster B — YouTube Thumbnails',
    description: 'Thumbnail downloads, URL formats, MaxRes 1280×720 checks, and image dimensions.',
    primaryToolId: 'thumbnail-downloader',
  },
  C: {
    key: 'C',
    label: 'Cluster C — YouTube SEO',
    description: 'Video tags, titles, descriptions, hashtags, and search discoverability.',
    primaryToolId: 'tags-extractor',
  },
  D: {
    key: 'D',
    label: 'Cluster D — Content Repurposing',
    description: 'Video summaries, study notes, chapters, and turning long videos into structured content.',
    primaryToolId: 'transcript-summarizer',
  },
  E: {
    key: 'E',
    label: 'Cluster E — Creator Productivity',
    description: 'Repeatable creator workflows, research organization, planning, and analysis.',
    primaryToolId: null,
  },
  general: {
    key: 'general',
    label: 'General Creator Guides',
    description: 'Cross-cutting guides and VidForge platform updates.',
    primaryToolId: null,
  },
};

export type ArticleStatus =
  | 'draft'
  | 'researching'
  | 'in_review'
  | 'approved'
  | 'scheduled'
  | 'published'
  | 'unpublished'
  | 'archived';

export type SearchIntent =
  | 'informational'
  | 'tutorial'
  | 'comparison'
  | 'troubleshooting'
  | 'navigational'
  | 'commercial';

export type TopicRegistryStatus =
  | 'discovered'
  | 'planned'
  | 'generated'
  | 'rejected'
  | 'researching'
  | 'drafted'
  | 'reviewing'
  | 'approved'
  | 'scheduled'
  | 'published'
  | 'unpublished'
  | 'archived';

export type DuplicateDecision = 'allow' | 'warn_update_existing' | 'block_duplicate';

export type DuplicateRecommendedAction =
  | 'create_new'
  | 'update_existing'
  | 'expand_existing'
  | 'refresh_existing'
  | 'consolidate'
  | 'skip';

export interface DuplicateMatchItem {
  sourceType: 'article' | 'topic_registry';
  id: string;
  title: string;
  slug?: string;
  status: string;
  primaryKeyword?: string;
  searchIntent?: string;
  titleSimilarity: number; // 0..1
  contentSimilarity: number; // 0..1
  keywordOverlap: number; // 0..1
  intentMatch: boolean;
  cannibalizationRisk: 'none' | 'low' | 'medium' | 'high';
  combinedScore: number; // 0..100
  reasons: string[];
  recommendedAction: DuplicateRecommendedAction;
}

export interface DuplicateCheckReport {
  decision: DuplicateDecision;
  overallRiskScore: number; // 0..100
  recommendedAction: DuplicateRecommendedAction;
  matches: DuplicateMatchItem[];
  inspectedArticleCount: number;
  inspectedTopicCount: number;
  checkedAt: string;
  formulaExplanation: string;
}

export interface DuplicateOverrideRecord {
  acknowledged: boolean;
  reason: string;
  overriddenByEmail: string;
  overriddenAt: string;
  matchedIds: string[];
}

export interface ArticleFaqItem {
  question: string;
  answer: string;
}

export interface ResearchSourceItem {
  title: string;
  url: string;
  sourceType?: string;
  publishedOrUpdatedDate?: string;
  note?: string;
  retrievedAt?: string;
}

export interface QualityAuditResult {
  overallAssessment: string;
  readinessBand: 'needs_work' | 'review_required' | 'ready_for_human_approval';
  issues: Array<{ severity: 'low' | 'medium' | 'high'; area: string; message: string; suggestion: string }>;
  suggestions: string[];
  missingInformation: string[];
  sourceWarnings: string[];
  aiSearchChecks?: AiSearchReadinessResult;
  disclaimer: string;
  auditedAt: string;
}

export interface AiSearchReadinessItem {
  key: string;
  label: string;
  passed: boolean;
  note: string;
}

export interface AiSearchReadinessResult {
  checks: AiSearchReadinessItem[];
  passedCount: number;
  totalCount: number;
  disclaimer: string;
}

export interface ArticleRecord {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  contentMarkdown: string;
  contentHtml: string;
  status: ArticleStatus;
  primaryKeyword: string;
  secondaryKeywords: string[];
  searchIntent: SearchIntent;
  clusterKey: ClusterKey;
  authorSlug: string;
  authorName: string;
  categorySlug: string;
  categoryName: string;
  tagSlugs: string[];
  recommendedToolIds: ToolId[];
  relatedArticleSlugs: string[];
  featuredImageUrl: string;
  featuredImageAlt: string;
  featuredImageCaption: string;
  faqs: ArticleFaqItem[];
  sources: ResearchSourceItem[];
  seoTitle: string;
  metaDescription: string;
  canonicalUrl: string;
  ogTitle: string;
  ogDescription: string;
  ogImageUrl: string;
  noindex: boolean;
  faqSchemaEligible: boolean;
  readingTimeMinutes: number;
  wordCount: number;
  version: number;
  aiGenerated: boolean;
  humanApprovedBy: string;
  humanApprovedAt: string;
  scheduledAt: string;
  publishedAt: string;
  qualityAudit?: QualityAuditResult | null;
  duplicateCheck?: DuplicateCheckReport | null;
  duplicateOverride?: DuplicateOverrideRecord | null;
  ownerUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdAtIso?: string;
  updatedAtIso?: string;
}

export interface ArticleVersionRecord {
  id: string;
  version: number;
  title: string;
  excerpt: string;
  contentMarkdown: string;
  status: string;
  changeNote: string;
  savedByEmail: string;
  createdAtIso?: string;
}

export interface AuthorRecord {
  id: string;
  name: string;
  slug: string;
  bio: string;
  roleTitle: string;
  avatarUrl: string;
  websiteUrl: string;
  updatedAtIso?: string;
}

export interface CategoryRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  clusterKey: ClusterKey;
  updatedAtIso?: string;
}

export interface TagRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  updatedAtIso?: string;
}

export interface AdminUserRecord {
  uid: string;
  email: string;
  displayName: string;
  role: 'owner' | 'admin' | 'editor';
  updatedAtIso?: string;
}

export interface TopicRegistryEntry {
  id: string;
  topic: string;
  normalizedTitle: string;
  primaryKeyword: string;
  normalizedKeyword: string;
  secondaryKeywords: string[];
  searchIntent: string;
  clusterKey: ClusterKey;
  status: TopicRegistryStatus;
  linkedArticleId?: string;
  linkedArticleSlug?: string;
  linkedOpportunityId?: string;
  rejectionReason?: string;
  fingerprintTokens: string[];
  createdAtIso?: string;
  updatedAtIso?: string;
}

export interface OpportunityScoreBreakdown {
  demandEvidence: number; // 0..20
  vidforgeRelevance: number; // 0..20
  searchIntentClarity: number; // 0..15
  rankingOpportunity: number; // 0..15
  competitionFeasibility: number; // 0..10
  toolConversionPotential: number; // 0..15
  seasonalOrTimeliness: number; // 0..5
  total: number; // 0..100
  note: string;
}

export interface ContentOpportunityRecord {
  id: string;
  topic: string;
  suggestedTitle: string;
  primaryKeyword: string;
  secondaryKeywords: string[];
  relatedQuestions: string[];
  searchIntent: SearchIntent;
  targetAudience: string;
  whyItMatters: string;
  relevantToolId: string;
  articleType: string;
  clusterKey: ClusterKey;
  competingContent: string;
  contentGaps: string;
  demandEvidence: string;
  dataSource: string;
  isMeasuredData: boolean;
  locale: string;
  priorityScore: number;
  scoreBreakdown: OpportunityScoreBreakdown;
  confidenceLevel: 'low' | 'medium' | 'high';
  recommendedAction: string;
  status: 'new' | 'saved' | 'planned' | 'in_autopilot' | 'drafted' | 'rejected';
  duplicateCheck?: DuplicateCheckReport | null;
  discoveredAt: string;
  updatedAtIso?: string;
}

export interface KeywordOpportunityRecord {
  id: string;
  keyword: string;
  category:
    | 'primary'
    | 'secondary'
    | 'long_tail'
    | 'question'
    | 'rising'
    | 'seasonal'
    | 'low_ctr'
    | 'existing_impressions'
    | 'visibility_opportunity';
  searchIntent: SearchIntent;
  relatedTopic: string;
  targetPage: string;
  dataSource: string;
  country: string;
  impressions?: number | null;
  clicks?: number | null;
  ctr?: number | null;
  avgPosition?: number | null;
  searchVolume?: number | null;
  difficulty?: number | null;
  recommendedAction: string;
  collectedAt: string;
}

export interface ContentResearchRecord {
  id: string;
  topic: string;
  primaryKeyword: string;
  searchIntentSummary: string;
  researchStatus: 'grounded' | 'incomplete_no_live_grounding' | 'manual';
  verifiedFacts: string[];
  assumptionsToVerify: string[];
  conflictingInfo: string[];
  missingInfo: string[];
  outdatedNotes: string[];
  sources: ResearchSourceItem[];
  linkedArticleId?: string;
  createdAtIso?: string;
}

export type IndexingStatusLabel =
  | 'published'
  | 'sitemap_included'
  | 'sitemap_submitted'
  | 'inspection_pending'
  | 'discovered'
  | 'crawled'
  | 'indexed'
  | 'not_indexed'
  | 'error'
  | 'unknown';

export interface IndexingRecord {
  id: string;
  articleId: string;
  url: string;
  slug: string;
  status: IndexingStatusLabel;
  httpStatus: number | null;
  inSitemap: boolean;
  sitemapSubmitted: boolean;
  canonicalOk: boolean | null;
  robotsOk: boolean | null;
  structuredDataOk: boolean | null;
  hasInitialHtmlContent?: boolean | null;
  lastCrawlTime?: string;
  lastInspectedAt?: string;
  lastCheckedAt?: string;
  warnings: string[];
  notes: string;
}

export interface EditorialCalendarItem {
  id: string;
  title: string;
  itemType: 'new_article' | 'content_refresh' | 'seasonal';
  status: 'planned' | 'researching' | 'draft' | 'in_review' | 'approved' | 'scheduled' | 'published';
  priority: 'low' | 'medium' | 'high';
  clusterKey: ClusterKey;
  targetDate: string;
  linkedArticleId?: string;
  linkedOpportunityId?: string;
  notes: string;
}

export interface ContentUpdateRecommendation {
  id: string;
  articleId: string;
  articleTitle: string;
  issue: string;
  evidence: string;
  period: string;
  recommendedAction: string;
  potentialBenefit: string;
  confidence: 'low' | 'medium' | 'high';
  status: 'open' | 'in_progress' | 'done' | 'dismissed';
  detectedAt: string;
}

export interface InternalLinkRecommendation {
  id: string;
  sourceArticleId: string;
  sourceTitle: string;
  destinationUrl: string;
  destinationLabel: string;
  anchorText: string;
  reason: string;
  alreadyLinked: boolean;
  status: 'pending' | 'approved' | 'dismissed';
}

export interface SeoSettingsRecord {
  siteUrl: string;
  defaultAuthorName: string;
  defaultOgImageUrl: string;
  duplicateWarnThreshold: number;
  duplicateBlockThreshold: number;
  requireHumanApproval: boolean;
}

export interface IntegrationStatusItem {
  providerId: string;
  name: string;
  status: 'connected' | 'not_connected' | 'configuration_incomplete' | 'permission_error';
  lastSyncAt?: string;
  lastError?: string;
  note: string;
  setupSteps: string[];
}

export interface ActivityLogRecord {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  actorUid: string;
  actorEmail: string;
  createdAtIso?: string;
}

export interface ConversionEventRecord {
  id: string;
  articleSlug: string;
  toolId: string;
  eventType:
    | 'article_view'
    | 'article_to_tool_click'
    | 'tool_launch_from_article'
    | 'tool_interaction_started'
    | 'tool_interaction_completed';
  createdAtIso?: string;
}

export interface AiCitationObservation {
  id: string;
  platform: string;
  query: string;
  articleSlug: string;
  observedUrl: string;
  notes: string;
  observedDate: string;
}
