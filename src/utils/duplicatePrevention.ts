import {
  ArticleRecord,
  DuplicateCheckReport,
  DuplicateDecision,
  DuplicateMatchItem,
  DuplicateRecommendedAction,
  TopicRegistryEntry,
} from '../data/cmsTypes.ts';

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'for', 'of', 'to', 'in', 'on', 'at', 'by',
  'with', 'about', 'into', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has',
  'had', 'do', 'does', 'did', 'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'this',
  'that', 'these', 'those', 'it', 'its', 'your', 'you', 'our', 'we', 'how', 'what', 'why', 'when', 'where',
  'which', 'who', 'complete', 'guide', 'ultimate', 'best', 'easy', 'free', 'fast', 'quick', 'step', 'steps',
  'tips', 'ways', '2025', '2026', '2027',
]);

export function normalizeTextForMatch(text: string): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stemLite(token: string): string {
  if (token.length > 5 && token.endsWith('ing')) return token.slice(0, -3);
  if (token.length > 4 && token.endsWith('ies')) return token.slice(0, -3) + 'y';
  if (token.length > 4 && token.endsWith('es')) return token.slice(0, -2);
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) return token.slice(0, -1);
  if (token.length > 4 && token.endsWith('ed')) return token.slice(0, -2);
  return token;
}

export function tokenizeSignificant(text: string): string[] {
  const norm = normalizeTextForMatch(text);
  if (!norm) return [];
  return norm
    .split(' ')
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t))
    .map(stemLite);
}

export function buildFingerprintTokens(
  title: string,
  primaryKeyword = '',
  secondaryKeywords: string[] = [],
  content = ''
): string[] {
  const counts = new Map<string, number>();
  const addTokens = (text: string, weight: number) => {
    for (const tok of tokenizeSignificant(text)) {
      counts.set(tok, (counts.get(tok) || 0) + weight);
    }
  };
  addTokens(title, 3);
  addTokens(primaryKeyword, 3);
  for (const kw of secondaryKeywords.slice(0, 15)) {
    addTokens(kw, 1.5);
  }
  addTokens(content.slice(0, 10000), 1);
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 80)
    .map(([tok]) => tok);
}

function jaccardSimilarity(tokensA: string[], tokensB: string[]): number {
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function diceBigramSimilarity(a: string, b: string): number {
  const normA = normalizeTextForMatch(a).replace(/\s+/g, '');
  const normB = normalizeTextForMatch(b).replace(/\s+/g, '');
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;
  if (normA.length < 2 || normB.length < 2) return 0;

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < normA.length - 1; i++) {
    const bg = normA.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1);
  }
  let matches = 0;
  for (let i = 0; i < normB.length - 1; i++) {
    const bg = normB.slice(i, i + 2);
    const count = bigramsA.get(bg) || 0;
    if (count > 0) {
      matches++;
      bigramsA.set(bg, count - 1);
    }
  }
  return (2 * matches) / (normA.length - 1 + (normB.length - 1));
}

function cosineSimilarity(tokensA: string[], tokensB: string[]): number {
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const freqA = new Map<string, number>();
  const freqB = new Map<string, number>();
  for (const t of tokensA) freqA.set(t, (freqA.get(t) || 0) + 1);
  for (const t of tokensB) freqB.set(t, (freqB.get(t) || 0) + 1);

  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (const [, v] of freqA) magA += v * v;
  for (const [, v] of freqB) magB += v * v;
  for (const [k, v] of freqA) {
    const vb = freqB.get(k);
    if (vb) dot += v * vb;
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

export interface DuplicateCandidateInput {
  excludeArticleId?: string;
  title: string;
  primaryKeyword?: string;
  secondaryKeywords?: string[];
  searchIntent?: string;
  clusterKey?: string;
  contentMarkdown?: string;
}

export interface DuplicateThresholds {
  warnScore: number; // default 40
  blockScore: number; // default 68
}

const DEFAULT_THRESHOLDS: DuplicateThresholds = {
  warnScore: 40,
  blockScore: 68,
};

function chooseRecommendedAction(
  status: string,
  titleSim: number,
  contentSim: number,
  kwOverlap: number,
  intentMatch: boolean
): DuplicateRecommendedAction {
  if (status === 'rejected') return 'skip';
  if (titleSim >= 0.82 || (kwOverlap >= 0.8 && intentMatch)) {
    return status === 'published' ? 'refresh_existing' : 'update_existing';
  }
  if (contentSim >= 0.52) {
    return status === 'published' ? 'expand_existing' : 'consolidate';
  }
  if (kwOverlap >= 0.55 && intentMatch) {
    return 'expand_existing';
  }
  return 'update_existing';
}

function scoreCannibalization(
  kwOverlap: number,
  intentMatch: boolean,
  titleSim: number,
  contentSim: number
): 'none' | 'low' | 'medium' | 'high' {
  if ((kwOverlap >= 0.75 && intentMatch) || (titleSim >= 0.75 && intentMatch)) return 'high';
  if (kwOverlap >= 0.5 || contentSim >= 0.5 || (titleSim >= 0.55 && intentMatch)) return 'medium';
  if (kwOverlap >= 0.3 || titleSim >= 0.35 || contentSim >= 0.3) return 'low';
  return 'none';
}

/**
 * Inspects all existing VidForge articles (published, draft, researching, in_review,
 * approved, scheduled, unpublished) and the persistent content-topic registry.
 * Flags exact/near-identical titles, semantic/topical content overlap, primary keyword
 * overlap, search-intent overlap, and keyword cannibalization risk.
 */
export function runDuplicateContentCheck(
  candidate: DuplicateCandidateInput,
  existingArticles: ArticleRecord[],
  topicRegistry: TopicRegistryEntry[],
  thresholds: DuplicateThresholds = DEFAULT_THRESHOLDS
): DuplicateCheckReport {
  const checkedAt = new Date().toISOString();
  const candNormTitle = normalizeTextForMatch(candidate.title);
  const candTitleTokens = tokenizeSignificant(candidate.title);
  const candKwNorm = normalizeTextForMatch(candidate.primaryKeyword || '');
  const candKwTokens = tokenizeSignificant(
    [candidate.primaryKeyword || '', ...(candidate.secondaryKeywords || [])].join(' ')
  );
  const candPrimaryKwTokens = tokenizeSignificant(candidate.primaryKeyword || '');
  const candContentTokens = tokenizeSignificant(
    `${candidate.title} ${candidate.primaryKeyword || ''} ${(candidate.secondaryKeywords || []).join(' ')} ${candidate.contentMarkdown || ''}`
  );
  const candIntent = normalizeTextForMatch(candidate.searchIntent || '');

  const inspectedArticles = existingArticles.filter(
    (a) => a.id !== candidate.excludeArticleId && a.status !== 'archived'
  );
  const linkedArticleIdsSeen = new Set<string>();
  const matches: DuplicateMatchItem[] = [];

  for (const article of inspectedArticles) {
    linkedArticleIdsSeen.add(article.id);
    const artNormTitle = normalizeTextForMatch(article.title);
    const artTitleTokens = tokenizeSignificant(article.title);
    const artKwNorm = normalizeTextForMatch(article.primaryKeyword || '');
    const artPrimaryKwTokens = tokenizeSignificant(article.primaryKeyword || '');
    const artKwTokens = tokenizeSignificant(
      [article.primaryKeyword || '', ...(article.secondaryKeywords || [])].join(' ')
    );
    const artContentTokens = tokenizeSignificant(
      `${article.title} ${article.excerpt || ''} ${article.primaryKeyword || ''} ${(article.secondaryKeywords || []).join(' ')} ${article.contentMarkdown || ''}`
    );
    const artIntent = normalizeTextForMatch(article.searchIntent || '');

    const exactTitle = Boolean(candNormTitle && artNormTitle && candNormTitle === artNormTitle);
    const titleDice = diceBigramSimilarity(candNormTitle, artNormTitle);
    const titleJacc = jaccardSimilarity(candTitleTokens, artTitleTokens);
    const titleSim = exactTitle ? 1 : Math.min(1, Math.max(titleDice * 0.6 + titleJacc * 0.4, titleJacc));

    const exactKw = Boolean(candKwNorm && artKwNorm && candKwNorm === artKwNorm);
    const primaryKwJacc = jaccardSimilarity(candPrimaryKwTokens, artPrimaryKwTokens);
    const allKwJacc = jaccardSimilarity(candKwTokens, artKwTokens);
    const keywordOverlap = exactKw
      ? 1
      : Math.min(1, Math.max(primaryKwJacc * 0.75 + allKwJacc * 0.25, primaryKwJacc));

    const hasBodyContent = Boolean(candidate.contentMarkdown?.trim() && article.contentMarkdown?.trim());
    const contentCos = cosineSimilarity(candContentTokens, artContentTokens);
    const contentJacc = jaccardSimilarity(
      candContentTokens.slice(0, 250),
      artContentTokens.slice(0, 250)
    );
    const contentSimilarity = hasBodyContent
      ? Math.min(1, contentCos * 0.7 + contentJacc * 0.3)
      : Math.min(1, contentCos * 0.65);

    const intentMatch = Boolean(candIntent && artIntent && candIntent === artIntent);
    const sameCluster = Boolean(
      candidate.clusterKey &&
        article.clusterKey &&
        candidate.clusterKey !== 'general' &&
        candidate.clusterKey === article.clusterKey
    );

    const rawScore =
      titleSim * 38 +
      keywordOverlap * 30 +
      contentSimilarity * 24 +
      (intentMatch && (titleSim >= 0.3 || keywordOverlap >= 0.3) ? 5 : 0) +
      (sameCluster && (titleSim >= 0.25 || keywordOverlap >= 0.35) ? 3 : 0);
    const combinedScore = Math.round(Math.min(100, rawScore));

    if (combinedScore < 28 && !exactTitle && !exactKw) continue;

    const reasons: string[] = [];
    if (exactTitle) reasons.push('Exact normalized title match.');
    else if (titleSim >= 0.6) reasons.push(`Near-identical title (${Math.round(titleSim * 100)}% similarity).`);
    else if (titleSim >= 0.35) reasons.push(`Moderately similar title (${Math.round(titleSim * 100)}%).`);

    if (exactKw) reasons.push(`Identical primary keyword ("${article.primaryKeyword}").`);
    else if (keywordOverlap >= 0.55) reasons.push(`High primary/secondary keyword overlap (${Math.round(keywordOverlap * 100)}%).`);

    if (contentSimilarity >= 0.5) reasons.push(`High topical/semantic content overlap (${Math.round(contentSimilarity * 100)}%).`);
    else if (contentSimilarity >= 0.35) reasons.push(`Noticeable subject overlap (${Math.round(contentSimilarity * 100)}%).`);

    if (intentMatch && (keywordOverlap >= 0.4 || titleSim >= 0.4)) {
      reasons.push(`Same search intent (${article.searchIntent}) — keyword cannibalization risk.`);
    }

    matches.push({
      sourceType: 'article',
      id: article.id,
      title: article.title,
      slug: article.slug,
      status: article.status,
      primaryKeyword: article.primaryKeyword,
      searchIntent: article.searchIntent,
      titleSimilarity: Number(titleSim.toFixed(2)),
      contentSimilarity: Number(contentSimilarity.toFixed(2)),
      keywordOverlap: Number(keywordOverlap.toFixed(2)),
      intentMatch,
      cannibalizationRisk: scoreCannibalization(keywordOverlap, intentMatch, titleSim, contentSimilarity),
      combinedScore,
      reasons,
      recommendedAction: chooseRecommendedAction(article.status, titleSim, contentSimilarity, keywordOverlap, intentMatch),
    });
  }

  // Also inspect persistent topicRegistry entries (including rejected / planned / generated topics
  // not yet turned into active articles, or unlinked from an article).
  for (const entry of topicRegistry) {
    if (entry.linkedArticleId && linkedArticleIdsSeen.has(entry.linkedArticleId)) continue;
    if (entry.linkedArticleId && entry.linkedArticleId === candidate.excludeArticleId) continue;

    const entryNormTitle = normalizeTextForMatch(entry.topic || entry.normalizedTitle);
    const entryTitleTokens = tokenizeSignificant(entry.topic || entry.normalizedTitle);
    const entryKwNorm = normalizeTextForMatch(entry.primaryKeyword || entry.normalizedKeyword || '');
    const entryKwTokens = tokenizeSignificant(
      [entry.primaryKeyword || '', ...(entry.secondaryKeywords || [])].join(' ')
    );
    const entryFingerprint = entry.fingerprintTokens?.length ? entry.fingerprintTokens : entryTitleTokens;
    const entryIntent = normalizeTextForMatch(entry.searchIntent || '');

    const exactTitle = Boolean(candNormTitle && entryNormTitle && candNormTitle === entryNormTitle);
    const titleDice = diceBigramSimilarity(candNormTitle, entryNormTitle);
    const titleJacc = jaccardSimilarity(candTitleTokens, entryTitleTokens);
    const titleSim = exactTitle ? 1 : Math.min(1, Math.max(titleDice * 0.6 + titleJacc * 0.4, titleJacc));

    const exactKw = Boolean(candKwNorm && entryKwNorm && candKwNorm === entryKwNorm);
    const keywordOverlap = exactKw
      ? 1
      : jaccardSimilarity(candPrimaryKwTokens.length ? candPrimaryKwTokens : candKwTokens, entryKwTokens);

    const contentSimilarity = jaccardSimilarity(candContentTokens.slice(0, 120), entryFingerprint);
    const intentMatch = Boolean(candIntent && entryIntent && candIntent === entryIntent);

    const combinedScore = Math.round(
      Math.min(
        100,
        titleSim * 40 + keywordOverlap * 32 + contentSimilarity * 23 + (intentMatch && titleSim >= 0.3 ? 5 : 0)
      )
    );
    if (combinedScore < 32 && !exactTitle && !exactKw) continue;

    const reasons: string[] = [];
    if (entry.status === 'rejected') {
      reasons.push(
        `Previously rejected topic in registry${entry.rejectionReason ? `: ${entry.rejectionReason}` : '.'}`
      );
    }
    if (exactTitle) reasons.push('Exact match in persistent content-topic registry.');
    else if (titleSim >= 0.55) reasons.push(`Similar tracked topic (${Math.round(titleSim * 100)}% title similarity).`);
    if (exactKw) reasons.push(`Same tracked primary keyword ("${entry.primaryKeyword}").`);
    else if (keywordOverlap >= 0.55) reasons.push(`Keyword overlap with registry topic (${Math.round(keywordOverlap * 100)}%).`);
    if (intentMatch && (keywordOverlap >= 0.4 || titleSim >= 0.4)) {
      reasons.push(`Matching search intent (${entry.searchIntent}).`);
    }

    matches.push({
      sourceType: 'topic_registry',
      id: entry.id,
      title: entry.topic,
      slug: entry.linkedArticleSlug,
      status: entry.status,
      primaryKeyword: entry.primaryKeyword,
      searchIntent: entry.searchIntent,
      titleSimilarity: Number(titleSim.toFixed(2)),
      contentSimilarity: Number(contentSimilarity.toFixed(2)),
      keywordOverlap: Number(keywordOverlap.toFixed(2)),
      intentMatch,
      cannibalizationRisk: scoreCannibalization(keywordOverlap, intentMatch, titleSim, contentSimilarity),
      combinedScore,
      reasons,
      recommendedAction: chooseRecommendedAction(entry.status, titleSim, contentSimilarity, keywordOverlap, intentMatch),
    });
  }

  matches.sort((a, b) => b.combinedScore - a.combinedScore);
  const top = matches[0];
  const overallRiskScore = top ? top.combinedScore : 0;

  let decision: DuplicateDecision = 'allow';
  let recommendedAction: DuplicateRecommendedAction = 'create_new';
  if (top) {
    if (overallRiskScore >= thresholds.blockScore || top.titleSimilarity >= 0.9 || (top.keywordOverlap >= 0.95 && top.intentMatch)) {
      decision = 'block_duplicate';
      recommendedAction = top.recommendedAction;
    } else if (overallRiskScore >= thresholds.warnScore) {
      decision = 'warn_update_existing';
      recommendedAction = top.recommendedAction;
    }
  }

  return {
    decision,
    overallRiskScore,
    recommendedAction,
    matches: matches.slice(0, 12),
    inspectedArticleCount: inspectedArticles.length,
    inspectedTopicCount: topicRegistry.length,
    checkedAt,
    formulaExplanation:
      'Risk score (0–100) = title similarity (38%) + primary/secondary keyword overlap (30%) + TF-IDF/Jaccard content similarity (24%) + intent match bonus (5%) + same cluster bonus (3%). Warn ≥ ' +
      thresholds.warnScore +
      ', block ≥ ' +
      thresholds.blockScore +
      '. Heuristic check only; editorial review remains required.',
  };
}
