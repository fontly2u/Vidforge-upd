import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Link2, RefreshCw } from 'lucide-react';
import { CONTENT_CLUSTERS, InternalLinkRecommendation } from '../../data/cmsTypes.ts';
import { TOOLS_REGISTRY } from '../../data/tools.ts';
import {
  listAllArticlesAdmin,
  listInternalLinkRecommendations,
  saveInternalLinkRecommendation,
} from '../../services/cmsService.ts';
import { extractInternalLinks } from '../../utils/sanitizeHtml.ts';

export const AdminInternalLinksPage: React.FC = () => {
  const [recs, setRecs] = useState<InternalLinkRecommendation[]>([]);
  const [scanning, setScanning] = useState(false);

  const load = async () => {
    setRecs(await listInternalLinkRecommendations().catch(() => []));
  };

  useEffect(() => {
    void load();
  }, []);

  const handleAnalyze = async () => {
    setScanning(true);
    try {
      const articles = await listAllArticlesAdmin(200);
      for (const a of articles) {
        const existingLinks = extractInternalLinks(a.contentMarkdown || '');
        const primaryToolId = CONTENT_CLUSTERS[a.clusterKey]?.primaryToolId;
        const tool = TOOLS_REGISTRY.find((t) => t.id === primaryToolId);
        if (tool) {
          const already = existingLinks.some((l) => l.includes(tool.path));
          if (!already) {
            await saveInternalLinkRecommendation({
              id: `${a.id}_${tool.id}`,
              sourceArticleId: a.id,
              sourceTitle: a.title,
              destinationUrl: tool.path,
              destinationLabel: tool.name,
              anchorText: `free ${tool.name}`,
              reason: `Matches topic cluster ${a.clusterKey} and helps readers apply this guide directly.`,
              alreadyLinked: false,
              status: 'pending',
            });
          }
        }
      }
      await load();
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Internal Linking</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Find contextual link opportunities connecting guides to VidForge&rsquo;s 5 free creator tools.
          </p>
        </div>
        <button
          type="button"
          disabled={scanning}
          onClick={() => void handleAnalyze()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
          Analyze Articles
        </button>
      </div>

      <div className="divide-y divide-zinc-800 rounded-2xl border border-zinc-800 bg-zinc-900/50">
        {recs.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-400">
            <Link2 className="mx-auto mb-2 h-6 w-6 text-zinc-500" />
            No missing contextual link opportunities flagged yet.
          </div>
        ) : (
          recs.map((r) => (
            <div key={r.id} className="p-4 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link to={`/admin/articles/${r.sourceArticleId}`} className="font-semibold text-white hover:text-emerald-300">
                  {r.sourceTitle}
                </Link>
                <span className="text-emerald-400">→ {r.destinationUrl}</span>
              </div>
              <div className="text-zinc-400">
                Suggested anchor: <strong>&ldquo;{r.anchorText}&rdquo;</strong> — {r.reason}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
