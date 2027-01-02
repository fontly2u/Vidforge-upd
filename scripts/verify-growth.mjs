import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { runDuplicateContentCheck } from '../src/utils/duplicatePrevention.ts';
import { renderSafeMarkdown, sanitizeExistingHtml, sanitizeUrl } from '../src/utils/sanitizeHtml.ts';
import {
  buildArticleJsonLd,
  calculateTransparentOpportunityScore,
  evaluateAiSearchReadiness,
} from '../src/utils/seoValidation.ts';

async function runTests() {
  console.log('=== 1. Duplicate-Content Prevention Tests ===');
  const existingArticles = [
    {
      id: 'export-youtube-transcript-srt',
      title: 'How to Export YouTube Transcripts as SRT and VTT',
      slug: 'export-youtube-transcript-srt',
      status: 'published',
      primaryKeyword: 'export youtube transcript srt',
      secondaryKeywords: ['youtube captions vtt', 'download transcript'],
      searchIntent: 'tutorial',
      clusterKey: 'A',
      contentMarkdown:
        'Learn how to extract a YouTube transcript and save clean SRT or VTT subtitle files with accurate timestamps for editors, accessibility, and repurposing workflows.',
    },
    {
      id: 'youtube-thumbnail-dimensions',
      title: 'YouTube Thumbnail Dimensions and MaxRes 1280x720 Guide',
      slug: 'youtube-thumbnail-dimensions',
      status: 'draft',
      primaryKeyword: 'youtube thumbnail dimensions',
      secondaryKeywords: ['maxres 1280x720', 'thumbnail size'],
      searchIntent: 'informational',
      clusterKey: 'B',
      contentMarkdown:
        'YouTube thumbnails should be 1280x720 pixels in a 16:9 aspect ratio with a clear focal subject and minimal readable text.',
    },
  ];
  const registry = [
    {
      id: 'reg_rejected_1',
      topic: 'How to Download YouTube Thumbnails in 4K Resolution',
      normalizedTitle: 'how to download youtube thumbnails in 4k resolution',
      primaryKeyword: 'download youtube thumbnail 4k',
      normalizedKeyword: 'download youtube thumbnail 4k',
      secondaryKeywords: [],
      searchIntent: 'tutorial',
      clusterKey: 'B',
      status: 'rejected',
      rejectionReason: 'YouTube does not serve native 4K thumbnails; MaxRes is 1280x720.',
      fingerprintTokens: ['download', 'youtube', 'thumbnail', 'resolution'],
    },
  ];

  // Exact title -> must block
  const exact = runDuplicateContentCheck(
    {
      title: 'How to Export YouTube Transcripts as SRT and VTT',
      primaryKeyword: 'export youtube transcript srt',
      searchIntent: 'tutorial',
      clusterKey: 'A',
    },
    existingArticles,
    registry
  );
  assert.equal(exact.decision, 'block_duplicate', `Expected block_duplicate, got ${exact.decision} (${exact.overallRiskScore})`);

  // Near-identical / keyword cannibalization -> warn or block
  const near = runDuplicateContentCheck(
    {
      title: 'Exporting YouTube Transcripts into SRT & VTT Subtitle Files',
      primaryKeyword: 'export youtube transcript srt',
      searchIntent: 'tutorial',
      clusterKey: 'A',
      contentMarkdown:
        'Extract YouTube transcripts and save clean SRT or VTT subtitle files with accurate timestamps for video editors and accessibility.',
    },
    existingArticles,
    registry
  );
  assert.notEqual(near.decision, 'allow', `Expected overlap detection, got allow (${near.overallRiskScore})`);
  assert.ok(near.matches.length >= 1, 'Expected at least 1 match');

  // Rejected topic in registry -> warn or block
  const rej = runDuplicateContentCheck(
    {
      title: 'How to Download YouTube Thumbnails in 4K Resolution',
      primaryKeyword: 'download youtube thumbnail 4k',
      searchIntent: 'tutorial',
      clusterKey: 'B',
    },
    existingArticles,
    registry
  );
  assert.equal(rej.decision, 'block_duplicate', `Expected block on rejected registry entry, got ${rej.decision}`);

  // Distinct topic -> allow
  const distinct = runDuplicateContentCheck(
    {
      title: 'YouTube Chapter Timestamp Formatting Checklist for Long Podcasts',
      primaryKeyword: 'youtube chapter timestamps podcast',
      searchIntent: 'informational',
      clusterKey: 'D',
      contentMarkdown:
        'Organize long podcast episodes with 00:00 intro chapters so listeners can jump directly to key segments and discussions.',
    },
    existingArticles,
    registry
  );
  assert.equal(distinct.decision, 'allow', `Expected allow for distinct topic, got ${distinct.decision} (${distinct.overallRiskScore})`);
  console.log('PASS: Duplicate detection (exact, near/semantic/keyword, rejected registry, distinct).');

  console.log('=== 2. XSS & HTML Sanitization Tests ===');
  const dirtyMd = '# Title\n\n<script>alert(1)</script>\n\n[Click](javascript:alert(2)) and [Safe](https://vidforgehq.netlify.app/tools/)';
  const rendered = renderSafeMarkdown(dirtyMd);
  assert.ok(!rendered.includes('<script'), 'Must strip/escape <script>');
  assert.ok(!rendered.includes('javascript:'), 'Must strip javascript: links');
  assert.ok(rendered.includes('https://vidforgehq.netlify.app/tools/'), 'Must preserve safe links');

  const dirtyHtml = '<p onclick="evil()">Hi</p><img src="x" onerror="alert(1)"><script>bad()</script>';
  const cleanedHtml = sanitizeExistingHtml(dirtyHtml);
  assert.ok(!cleanedHtml.includes('<script'), 'Must strip <script> from existing HTML');
  assert.ok(!cleanedHtml.includes('onerror='), 'Must strip onerror handler');
  assert.ok(!cleanedHtml.includes('onclick='), 'Must strip onclick handler');
  assert.equal(sanitizeUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeUrl('data:text/html,hi'), '');
  assert.equal(sanitizeUrl('/tools/transcript-generator'), '/tools/transcript-generator');
  console.log('PASS: XSS & URL sanitization.');

  console.log('=== 3. SEO, JSON-LD & Opportunity Scoring Tests ===');
  const sampleArticle = {
    ...existingArticles[0],
    excerpt: 'Extract clean YouTube transcripts as SRT or VTT files.',
    seoTitle: 'How to Export YouTube Transcripts (SRT & VTT)',
    metaDescription: 'Step-by-step guide to exporting clean YouTube transcripts as SRT and VTT subtitle files.',
    authorName: 'VidForge Editorial',
    authorSlug: 'vidforge-editorial',
    faqs: [{ question: 'Is SRT free?', answer: 'Yes, SRT is a plain-text subtitle format.' }],
    sources: [{ title: 'YouTube Help', url: 'https://support.google.com/youtube/' }],
    faqSchemaEligible: true,
    publishedAt: '2026-01-01T00:00:00.000Z',
    noindex: false,
  };
  const ld = buildArticleJsonLd(sampleArticle, 'https://vidforgehq.netlify.app');
  const types = ld['@graph'].map((n) => n['@type']);
  assert.ok(types.includes('BlogPosting'), 'Missing BlogPosting JSON-LD');
  assert.ok(types.includes('BreadcrumbList'), 'Missing BreadcrumbList JSON-LD');
  assert.ok(types.includes('FAQPage'), 'Expected FAQPage JSON-LD when eligible');

  const noFaqLd = buildArticleJsonLd({ ...sampleArticle, faqSchemaEligible: false }, 'https://vidforgehq.netlify.app');
  assert.ok(!noFaqLd['@graph'].some((n) => n['@type'] === 'FAQPage'), 'FAQPage must not emit when disabled');

  const aiReady = evaluateAiSearchReadiness(sampleArticle);
  assert.ok(aiReady.totalCount >= 5 && aiReady.disclaimer.includes('No special schema'), 'Missing disclaimer');

  const score = calculateTransparentOpportunityScore({
    hasMeasuredDemand: false,
    vidforgeRelevance: 5,
    intentClarity: 5,
    rankingOpportunity: 4,
    competitionFeasibility: 4,
    toolConversionPotential: 5,
  });
  assert.equal(score.demandEvidence, 5, 'Unmeasured demand must stay capped at 5');
  assert.ok(score.note.includes('AI-estimated'), 'Score must disclose AI-estimated nature');
  console.log('PASS: SEO, JSON-LD & transparent opportunity scoring.');

  console.log('=== 4. Source & Dist Integrity Checks ===');
  const root = process.cwd();
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'public/manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.orientation, 'portrait', 'manifest.webmanifest must enforce orientation: "portrait"');

  const sw = await fs.readFile(path.join(root, 'public/sw.js'), 'utf8');
  assert.ok(sw.includes("const CACHE_VERSION = 'v5';"), 'sw.js must be bumped to v5');
  assert.ok(sw.includes("'/api/admin/'") && sw.includes('isAdminPath'), 'sw.js must bypass /admin and /api/admin/');

  const ytUtil = await fs.readFile(path.join(root, 'src/utils/youtube.ts'), 'utf8');
  assert.ok(ytUtil.includes('HD MaxRes (720p)'), 'Thumbnail label must remain HD MaxRes (720p)');

  const distDir = path.join(root, 'dist');
  const distExists = await fs.stat(distDir).then(() => true).catch(() => false);
  if (distExists) {
    const requiredPages = [
      'index.html',
      'tools/index.html',
      'tools/transcript-generator/index.html',
      'tools/thumbnail-downloader/index.html',
      'tools/tags-extractor/index.html',
      'tools/title-description-generator/index.html',
      'tools/transcript-summarizer/index.html',
      'about/index.html',
      'help/index.html',
      'privacy/index.html',
      'blog/index.html',
      '404.html',
    ];
    for (const rel of requiredPages) {
      const html = await fs.readFile(path.join(distDir, rel), 'utf8');
      const gaMatches = html.match(/G-YRJTCJLYW6/g) || [];
      const adsMatches = html.match(/ca-pub-7277679731322550/g) || [];
      assert.ok(gaMatches.length >= 1, `${rel} missing GA4 tag`);
      assert.equal(adsMatches.length, 1, `${rel} must contain AdSense script exactly once (found ${adsMatches.length})`);
      assert.ok(html.includes('Ho8anKaQMgiLW-Zpra-HKswBFN1Frw2tqIxY7LrEilI'), `${rel} missing GSC meta`);
    }
    const sitemap = await fs.readFile(path.join(distDir, 'sitemap.xml'), 'utf8');
    assert.ok(sitemap.includes('/blog/'), 'sitemap.xml missing /blog/');
    assert.ok(!sitemap.includes('/admin'), 'sitemap.xml must never contain /admin');
    const robots = await fs.readFile(path.join(distDir, 'robots.txt'), 'utf8');
    assert.ok(robots.includes('Disallow: /admin/'), 'robots.txt must disallow /admin/');
    const feed = await fs.readFile(path.join(distDir, 'feed.xml'), 'utf8');
    assert.ok(feed.includes('<rss version="2.0"'), 'feed.xml must be valid RSS 2.0');
    console.log('PASS: All dist/ prerender, GA4, AdSense, GSC, sitemap, robots, RSS, PWA checks passed.');
  } else {
    console.log('SKIP: dist/ not built yet.');
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
