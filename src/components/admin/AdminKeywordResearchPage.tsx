import React, { useEffect, useState } from 'react';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import { KeywordOpportunityRecord, SearchIntent } from '../../data/cmsTypes.ts';
import {
  deleteKeywordOpportunity,
  listKeywordOpportunities,
  saveKeywordOpportunity,
} from '../../services/cmsService.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { callIntegrationAction } from './adminApi.ts';

export const AdminKeywordResearchPage: React.FC = () => {
  const { getIdToken } = useAuth();
  const [keywords, setKeywords] = useState<KeywordOpportunityRecord[]>([]);
  const [keyword, setKeyword] = useState('');
  const [category, setCategory] = useState<KeywordOpportunityRecord['category']>('long_tail');
  const [intent, setIntent] = useState<SearchIntent>('informational');
  const [relatedTopic, setRelatedTopic] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    try {
      setKeywords(await listKeywordOpportunities(200));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load keywords.');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyword.trim()) return;
    await saveKeywordOpportunity({
      keyword: keyword.trim(),
      category,
      searchIntent: intent,
      relatedTopic: relatedTopic.trim(),
      targetPage: '',
      dataSource: 'manual_admin_entry',
      country: 'global',
      impressions: null,
      clicks: null,
      ctr: null,
      avgPosition: null,
      searchVolume: null,
      difficulty: null,
      recommendedAction: 'evaluate_for_guide',
      collectedAt: new Date().toISOString(),
    });
    setKeyword('');
    setRelatedTopic('');
    setMessage('Keyword added (search volume left blank — no fabricated figures).');
    await load();
  };

  const handleGscSync = async () => {
    const token = await getIdToken();
    if (!token) return;
    setSyncing(true);
    setError('');
    setMessage('');
    try {
      const res = await callIntegrationAction<{
        rows?: Array<{ keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number }>;
      }>(token, 'gsc_performance', { days: 28, dimensions: ['query'] });
      let added = 0;
      for (const row of (res.rows || []).slice(0, 50)) {
        const queryText = row.keys?.[0];
        if (!queryText) continue;
        await saveKeywordOpportunity({
          keyword: queryText,
          category: (row.impressions || 0) >= 20 ? 'existing_impressions' : 'visibility_opportunity',
          searchIntent: 'informational',
          relatedTopic: '',
          targetPage: '',
          dataSource: 'google_search_console_api',
          country: 'all',
          impressions: row.impressions ?? null,
          clicks: row.clicks ?? null,
          ctr: row.ctr ?? null,
          avgPosition: row.position ?? null,
          searchVolume: null,
          difficulty: null,
          recommendedAction: (row.ctr || 0) < 0.03 ? 'improve_title_meta' : 'expand_content',
          collectedAt: new Date().toISOString(),
        });
        added++;
      }
      setMessage(`Synced ${added} real queries from Google Search Console.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Search Console sync unavailable.');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Keyword Research</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Track manual seed keywords and real Search Console queries. Search volume and difficulty remain blank until a real keyword provider is connected.
          </p>
        </div>
        <button
          type="button"
          disabled={syncing}
          onClick={() => void handleGscSync()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
          Sync GSC Queries
        </button>
      </div>

      {message && <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">{message}</div>}
      {error && <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">{error}</div>}

      <form onSubmit={handleAdd} className="grid gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 sm:grid-cols-4">
        <input
          type="text"
          required
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="Keyword or question..."
          className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
        />
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as KeywordOpportunityRecord['category'])}
          className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
        >
          <option value="primary">Primary</option>
          <option value="secondary">Secondary</option>
          <option value="long_tail">Long-tail</option>
          <option value="question">Question</option>
          <option value="rising">Rising</option>
          <option value="seasonal">Seasonal</option>
          <option value="low_ctr">Low CTR</option>
          <option value="existing_impressions">Existing Impressions</option>
        </select>
        <select
          value={intent}
          onChange={(e) => setIntent(e.target.value as SearchIntent)}
          className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
        >
          <option value="informational">Informational</option>
          <option value="tutorial">Tutorial</option>
          <option value="comparison">Comparison</option>
          <option value="troubleshooting">Troubleshooting</option>
        </select>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Keyword
        </button>
      </form>

      <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/50">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-zinc-800 uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="px-4 py-3">Keyword</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Source</th>
              <th className="px-4 py-3">Impr / Clicks</th>
              <th className="px-4 py-3">Volume / Diff</th>
              <th className="px-4 py-3 text-right">Remove</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {keywords.map((k) => (
              <tr key={k.id}>
                <td className="px-4 py-3 font-medium text-white">{k.keyword}</td>
                <td className="px-4 py-3 text-zinc-400">{k.category.replace(/_/g, ' ')}</td>
                <td className="px-4 py-3 text-zinc-500">{k.dataSource}</td>
                <td className="px-4 py-3 text-zinc-300">
                  {k.impressions != null ? `${k.impressions} / ${k.clicks ?? 0}` : 'Not measured'}
                </td>
                <td className="px-4 py-3 text-zinc-500">
                  {k.searchVolume != null ? k.searchVolume : '—'} / {k.difficulty != null ? k.difficulty : '—'}
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => void deleteKeywordOpportunity(k.id).then(load)}
                    className="rounded p-1 text-zinc-500 hover:text-red-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {keywords.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-zinc-400">
                  No keywords stored yet. Add manually or connect Google Search Console API.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
