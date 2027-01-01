import React, { useEffect, useState } from 'react';
import { Plus, ShieldAlert } from 'lucide-react';
import { AiCitationObservation, ArticleRecord } from '../../data/cmsTypes.ts';
import {
  listAiCitationObservations,
  listAllArticlesAdmin,
  saveAiCitationObservation,
} from '../../services/cmsService.ts';
import { evaluateAiSearchReadiness } from '../../utils/seoValidation.ts';

export const AdminAiSearchVisibilityPage: React.FC = () => {
  const [articles, setArticles] = useState<ArticleRecord[]>([]);
  const [observations, setObservations] = useState<AiCitationObservation[]>([]);
  const [platform, setPlatform] = useState('Google AI Overviews');
  const [query, setQuery] = useState('');
  const [articleSlug, setArticleSlug] = useState('');
  const [observedUrl, setObservedUrl] = useState('');
  const [notes, setNotes] = useState('');

  const load = async () => {
    const [arts, obs] = await Promise.all([
      listAllArticlesAdmin(100).catch(() => []),
      listAiCitationObservations().catch(() => []),
    ]);
    setArticles(arts);
    setObservations(obs);
  };

  useEffect(() => {
    void load();
  }, []);

  const handleAddObs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    await saveAiCitationObservation({
      platform,
      query: query.trim(),
      articleSlug: articleSlug.trim(),
      observedUrl: observedUrl.trim(),
      notes: notes.trim(),
      observedDate: new Date().toISOString().slice(0, 10),
    });
    setQuery('');
    setObservedUrl('');
    setNotes('');
    await load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">AI Search Visibility</h1>
        <p className="mt-1 text-sm text-zinc-400">
          People-first readiness checks and manual citation observations. No tool can promise AI Overview placement or invent citation scores.
        </p>
      </div>

      <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-4 text-xs text-amber-100 flex items-start gap-2.5">
        <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-300" />
        <span>
          Google AI Overviews and LLM assistants do not expose guaranteed ranking APIs. Use the checklist below to keep guides clear, accurate, and well-attributed, and log real observed citations manually.
        </span>
      </div>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5">
        <h2 className="text-base font-semibold text-white">Article Readiness Overview</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800 uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="py-2 pr-4">Article</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2 pr-4">Checks Passed</th>
                <th className="py-2">Key Gaps</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {articles.map((a) => {
                const res = evaluateAiSearchReadiness(a);
                const missing = res.checks.filter((c) => !c.passed).map((c) => c.label);
                return (
                  <tr key={a.id}>
                    <td className="py-2.5 pr-4 font-medium text-white">{a.title}</td>
                    <td className="py-2.5 pr-4 text-zinc-400">{a.status}</td>
                    <td className="py-2.5 pr-4 text-emerald-400 font-semibold">
                      {res.passedCount}/{res.totalCount}
                    </td>
                    <td className="py-2.5 text-zinc-500">{missing.slice(0, 2).join(', ') || 'All checks passed'}</td>
                  </tr>
                );
              })}
              {articles.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-zinc-400">
                    No articles to evaluate yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-4">
        <h2 className="text-base font-semibold text-white">Manual AI Citation Observation Log</h2>
        <form onSubmit={handleAddObs} className="grid gap-3 sm:grid-cols-4">
          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
          >
            <option>Google AI Overviews</option>
            <option>Perplexity</option>
            <option>ChatGPT Search</option>
            <option>Bing Copilot</option>
          </select>
          <input
            type="text"
            required
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search prompt observed..."
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
          />
          <input
            type="text"
            value={articleSlug}
            onChange={(e) => setArticleSlug(e.target.value)}
            placeholder="Cited article slug"
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" />
            Log Observation
          </button>
        </form>
        <div className="divide-y divide-zinc-800/70 text-xs">
          {observations.map((o) => (
            <div key={o.id} className="py-2.5 flex flex-wrap justify-between gap-2">
              <div>
                <span className="font-semibold text-emerald-300">{o.platform}</span> ·{' '}
                <span className="text-white">{o.query}</span>
                {o.articleSlug && <span className="text-zinc-500"> → /blog/{o.articleSlug}</span>}
              </div>
              <span className="text-zinc-500">{o.observedDate}</span>
            </div>
          ))}
          {observations.length === 0 && (
            <div className="py-4 text-center text-zinc-500">No manual citation observations recorded yet.</div>
          )}
        </div>
      </section>
    </div>
  );
};
