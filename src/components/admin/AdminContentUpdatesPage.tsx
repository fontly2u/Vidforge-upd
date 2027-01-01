import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { ContentUpdateRecommendation } from '../../data/cmsTypes.ts';
import {
  listAllArticlesAdmin,
  listContentUpdateRecommendations,
  listTopicRegistry,
  saveContentUpdateRecommendation,
} from '../../services/cmsService.ts';
import { runDuplicateContentCheck } from '../../utils/duplicatePrevention.ts';
import { validateArticleSeo } from '../../utils/seoValidation.ts';

export const AdminContentUpdatesPage: React.FC = () => {
  const [recs, setRecs] = useState<ContentUpdateRecommendation[]>([]);
  const [scanning, setScanning] = useState(false);
  const [message, setMessage] = useState('');

  const load = async () => {
    setRecs(await listContentUpdateRecommendations().catch(() => []));
  };

  useEffect(() => {
    void load();
  }, []);

  const handleScan = async () => {
    setScanning(true);
    setMessage('');
    try {
      const [articles, registry] = await Promise.all([
        listAllArticlesAdmin(200),
        listTopicRegistry(250),
      ]);
      let created = 0;

      for (const a of articles) {
        const seoIssues = validateArticleSeo(a);
        const dup = runDuplicateContentCheck(
          {
            excludeArticleId: a.id,
            title: a.title,
            primaryKeyword: a.primaryKeyword,
            secondaryKeywords: a.secondaryKeywords,
            searchIntent: a.searchIntent,
            clusterKey: a.clusterKey,
            contentMarkdown: a.contentMarkdown,
          },
          articles,
          registry
        );

        if (dup.decision !== 'allow') {
          await saveContentUpdateRecommendation({
            id: `dup_${a.id}`,
            articleId: a.id,
            articleTitle: a.title,
            issue: `Potential content overlap (${dup.overallRiskScore}/100)`,
            evidence: `Matches: ${dup.matches.slice(0, 2).map((m) => m.title).join('; ')}`,
            period: 'Current library scan',
            recommendedAction: dup.recommendedAction.replace(/_/g, ' '),
            potentialBenefit: 'Reduce keyword cannibalization and consolidate ranking signals.',
            confidence: dup.decision === 'block_duplicate' ? 'high' : 'medium',
            status: 'open',
            detectedAt: new Date().toISOString(),
          });
          created++;
        } else if (seoIssues.some((i) => i.severity === 'warning')) {
          await saveContentUpdateRecommendation({
            id: `seo_${a.id}`,
            articleId: a.id,
            articleTitle: a.title,
            issue: seoIssues.filter((i) => i.severity === 'warning').map((i) => i.field).join(', '),
            evidence: seoIssues.filter((i) => i.severity === 'warning').map((i) => i.message).join(' | '),
            period: 'Current library scan',
            recommendedAction: 'Update metadata, alt text, or content depth in editor.',
            potentialBenefit: 'Improve clarity, crawlability, and snippet relevance.',
            confidence: 'medium',
            status: 'open',
            detectedAt: new Date().toISOString(),
          });
          created++;
        }
      }

      setMessage(`Scanned ${articles.length} article(s); generated/refreshed ${created} recommendation(s).`);
      await load();
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Content Updates &amp; Overlap Scanner</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Detect duplicate/overlapping articles, missing SEO metadata, thin sections, and consolidation opportunities.
          </p>
        </div>
        <button
          type="button"
          disabled={scanning}
          onClick={() => void handleScan()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
          Scan Existing Articles
        </button>
      </div>

      {message && <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">{message}</div>}

      <div className="space-y-3">
        {recs.length === 0 ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-10 text-center text-sm text-zinc-400">
            No update recommendations yet. Click &ldquo;Scan Existing Articles&rdquo; to audit overlaps and SEO warnings.
          </div>
        ) : (
          recs.map((r) => (
            <div key={r.id} className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link to={`/admin/articles/${r.articleId}`} className="text-sm font-semibold text-white hover:text-emerald-300">
                  {r.articleTitle}
                </Link>
                <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                  {r.confidence} confidence
                </span>
              </div>
              <div className="text-zinc-200"><strong>Issue:</strong> {r.issue}</div>
              <div className="text-zinc-400"><strong>Evidence:</strong> {r.evidence}</div>
              <div className="text-emerald-300"><strong>Action:</strong> {r.recommendedAction}</div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
