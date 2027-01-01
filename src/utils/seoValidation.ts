import {
  AiSearchReadinessItem,
  AiSearchReadinessResult,
  ArticleRecord,
  OpportunityScoreBreakdown,
} from '../data/cmsTypes.ts';
import { DEFAULT_SITE_URL } from '../data/seo.ts';
import { countWords, extractInternalLinks, extractToc } from './sanitizeHtml.ts';

export interface SeoValidationWarning {
  severity: 'info' | 'warning';
  field: string;
  message: string;
}

/**
 * Advisory SEO validation (does not treat arbitrary character lengths as rigid Google ranking rules).
 */
export function validateArticleSeo(article: Partial<ArticleRecord>): SeoValidationWarning[] {
  const warnings: SeoValidationWarning[] = [];
  const seoTitle = (article.seoTitle || article.title || '').trim();
  const metaDesc = (article.metaDescription || article.excerpt || '').trim();
  const slug = (article.slug || '').trim();
  const content = article.contentMarkdown || '';

  if (!seoTitle) {
    warnings.push({ severity: 'warning', field: 'seoTitle', message: 'Add a clear SEO title before publishing.' });
  } else if (seoTitle.length > 65) {
    warnings.push({
      severity: 'info',
      field: 'seoTitle',
      message: `SEO title is ${seoTitle.length} chars; Google may truncate longer titles on search results pages (advisory only).`,
    });
  }

  if (!metaDesc) {
    warnings.push({
      severity: 'warning',
      field: 'metaDescription',
      message: 'Add a concise meta description summarizing the practical answer readers will get.',
    });
  } else if (metaDesc.length > 165) {
    warnings.push({
      severity: 'info',
      field: 'metaDescription',
      message: `Meta description is ${metaDesc.length} chars; snippets often display ~150–160 chars (advisory only).`,
    });
  }

  if (!slug || !/^[a-z0-9-]+$/.test(slug)) {
    warnings.push({
      severity: 'warning',
      field: 'slug',
      message: 'URL slug should use lowercase letters, numbers, and hyphens only.',
    });
  }

  if (article.featuredImageUrl && !article.featuredImageAlt?.trim()) {
    warnings.push({
      severity: 'warning',
      field: 'featuredImageAlt',
      message: 'Featured image is missing descriptive alt text.',
    });
  }

  const words = countWords(content);
  if (words < 250) {
    warnings.push({
      severity: 'warning',
      field: 'contentMarkdown',
      message: `Article body is only ${words} words. Verify it completely satisfies the searcher’s question without padding.`,
    });
  }

  const links = extractInternalLinks(content);
  const hasToolLink = links.some((u) => u.includes('/tools/')) || (article.recommendedToolIds?.length || 0) > 0;
  if (!hasToolLink) {
    warnings.push({
      severity: 'info',
      field: 'internalLinks',
      message: 'Consider linking naturally to the most relevant VidForge tool when genuinely helpful.',
    });
  }

  return warnings;
}

/**
 * Evaluates an article against transparent AI Search & AI Overviews readiness practices.
 * Does NOT promise citations or invent an AI Overview ranking score.
 */
export function evaluateAiSearchReadiness(article: Partial<ArticleRecord>): AiSearchReadinessResult {
  const body = article.contentMarkdown || '';
  const toc = extractToc(body);
  const lower = body.toLowerCase();
  const hasDirectAnswer =
    body.trim().length > 80 && (lower.includes('## quick answer') || lower.includes('## direct answer') || body.split(/\n\n+/)[0]?.length >= 60);
  const hasClearHeadings = toc.length >= 2;
  const hasSteps = /(^|\n)\s*\d+\.\s+/m.test(body) || lower.includes('step 1');
  const hasExamples = lower.includes('example') || body.includes('```') || body.includes('|');
  const hasSources = (article.sources?.length || 0) > 0;
  const hasLimitations =
    lower.includes('limitation') || lower.includes('caveat') || lower.includes('note:') || lower.includes('troubleshoot');
  const hasFaqs = (article.faqs?.length || 0) > 0 || lower.includes('## frequently asked') || lower.includes('## faq');
  const hasAuthorAndDate = Boolean(article.authorName?.trim() && (article.publishedAt || article.updatedAtIso));
  const hasMetaDesc = Boolean((article.metaDescription || article.excerpt || '').trim().length >= 50);

  const checks: AiSearchReadinessItem[] = [
    {
      key: 'direct_answer',
      label: 'Clear direct answer opening',
      passed: Boolean(hasDirectAnswer),
      note: hasDirectAnswer ? 'Opening paragraph or Direct Answer section present.' : 'Add a concise answer near the top.',
    },
    {
      key: 'headings',
      label: 'Well-structured H2/H3 headings',
      passed: hasClearHeadings,
      note: hasClearHeadings ? `${toc.length} section headings detected.` : 'Break content into logical H2/H3 sections.',
    },
    {
      key: 'practical_steps',
      label: 'Actionable steps / ordered instructions',
      passed: hasSteps,
      note: hasSteps ? 'Numbered instructions found.' : 'Include clear numbered steps where appropriate.',
    },
    {
      key: 'examples',
      label: 'Concrete examples, tables, or code samples',
      passed: hasExamples,
      note: hasExamples ? 'Examples, table, or code block present.' : 'Add a realistic example or comparison table.',
    },
    {
      key: 'sources',
      label: 'Attributed supporting sources',
      passed: hasSources,
      note: hasSources ? `${article.sources?.length} supporting source(s) attached.` : 'Cite verifiable primary/official sources.',
    },
    {
      key: 'limitations',
      label: 'Honest limitations / troubleshooting',
      passed: hasLimitations,
      note: hasLimitations ? 'Limitations or troubleshooting context included.' : 'Document key caveats or common mistakes.',
    },
    {
      key: 'faqs',
      label: 'Helpful FAQs (when genuinely relevant)',
      passed: hasFaqs,
      note: hasFaqs ? 'FAQ items detected.' : 'Optional: add FAQs only when they answer real user questions.',
    },
    {
      key: 'metadata_and_author',
      label: 'Author attribution, date & meta description',
      passed: hasAuthorAndDate && hasMetaDesc,
      note: hasAuthorAndDate && hasMetaDesc ? 'Attribution and summary metadata present.' : 'Ensure author, date, and meta description are set.',
    },
  ];

  const passedCount = checks.filter((c) => c.passed).length;
  return {
    checks,
    passedCount,
    totalCount: checks.length,
    disclaimer:
      'Checklist reflects general people-first SEO and crawlability best practices. No special schema or checklist guarantees AI Overview citation or placement.',
  };
}

export function buildArticleCanonicalUrl(slug: string, siteUrl = DEFAULT_SITE_URL): string {
  const cleanOrigin = siteUrl.replace(/\/+$/, '');
  const cleanSlug = slug.replace(/^\/+|\/+$/g, '');
  return `${cleanOrigin}/blog/${cleanSlug}/`;
}

export function buildArticleJsonLd(article: ArticleRecord, siteUrl = DEFAULT_SITE_URL): Record<string, unknown> {
  const origin = siteUrl.replace(/\/+$/, '');
  const articleUrl = article.canonicalUrl || buildArticleCanonicalUrl(article.slug, origin);
  const imageUrl = article.ogImageUrl || article.featuredImageUrl || `${origin}/pwa-512x512.png`;
  const published = article.publishedAt || article.createdAtIso || undefined;
  const modified = article.updatedAtIso || published || undefined;

  const blogPosting: Record<string, unknown> = {
    '@type': 'BlogPosting',
    headline: article.seoTitle || article.title,
    description: article.metaDescription || article.excerpt,
    url: articleUrl,
    mainEntityOfPage: articleUrl,
    image: imageUrl,
    ...(published ? { datePublished: published } : {}),
    ...(modified ? { dateModified: modified } : {}),
    author: {
      '@type': 'Person',
      name: article.authorName || 'VidForge Editorial',
      ...(article.authorSlug ? { url: `${origin}/authors/${article.authorSlug}/` } : {}),
    },
    publisher: {
      '@type': 'Organization',
      name: 'VidForge',
      url: `${origin}/`,
      logo: {
        '@type': 'ImageObject',
        url: `${origin}/pwa-512x512.png`,
      },
    },
  };

  const breadcrumbs = {
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${origin}/` },
      { '@type': 'ListItem', position: 2, name: 'Blog', item: `${origin}/blog/` },
      ...(article.categorySlug && article.categoryName
        ? [
            {
              '@type': 'ListItem',
              position: 3,
              name: article.categoryName,
              item: `${origin}/blog/category/${article.categorySlug}/`,
            },
            { '@type': 'ListItem', position: 4, name: article.title, item: articleUrl },
          ]
        : [{ '@type': 'ListItem', position: 3, name: article.title, item: articleUrl }]),
    ],
  };

  const graph: Record<string, unknown>[] = [blogPosting, breadcrumbs];

  // Only emit FAQPage schema when explicitly marked compliant and visible FAQs exist.
  if (article.faqSchemaEligible && article.faqs?.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      url: articleUrl,
      mainEntity: article.faqs.map((f) => ({
        '@type': 'Question',
        name: f.question,
        acceptedAnswer: { '@type': 'Answer', text: f.answer },
      })),
    });
  }

  return { '@context': 'https://schema.org', '@graph': graph };
}

export function calculateTransparentOpportunityScore(input: {
  hasMeasuredDemand: boolean;
  demandImpressions?: number;
  vidforgeRelevance: number; // 1..5
  intentClarity: number; // 1..5
  rankingOpportunity: number; // 1..5
  competitionFeasibility: number; // 1..5
  toolConversionPotential: number; // 1..5
  isSeasonal?: boolean;
}): OpportunityScoreBreakdown {
  const demandEvidence = input.hasMeasuredDemand
    ? Math.min(20, 8 + Math.round(Math.log10(Math.max(1, input.demandImpressions || 10)) * 4))
    : 5; // Honestly low when estimated without GSC/measured data
  const vidforgeRelevance = Math.round(Math.max(1, Math.min(5, input.vidforgeRelevance)) * 4);
  const searchIntentClarity = Math.round(Math.max(1, Math.min(5, input.intentClarity)) * 3);
  const rankingOpportunity = Math.round(Math.max(1, Math.min(5, input.rankingOpportunity)) * 3);
  const competitionFeasibility = Math.round(Math.max(1, Math.min(5, input.competitionFeasibility)) * 2);
  const toolConversionPotential = Math.round(Math.max(1, Math.min(5, input.toolConversionPotential)) * 3);
  const seasonalOrTimeliness = input.isSeasonal ? 5 : 2;
  const total = Math.min(
    100,
    demandEvidence +
      vidforgeRelevance +
      searchIntentClarity +
      rankingOpportunity +
      competitionFeasibility +
      toolConversionPotential +
      seasonalOrTimeliness
  );
  return {
    demandEvidence,
    vidforgeRelevance,
    searchIntentClarity,
    rankingOpportunity,
    competitionFeasibility,
    toolConversionPotential,
    seasonalOrTimeliness,
    total,
    note: input.hasMeasuredDemand
      ? 'Includes measured Search Console demand evidence.'
      : 'AI-estimated opportunity score — no measured Search Console volume attached yet.',
  };
}
