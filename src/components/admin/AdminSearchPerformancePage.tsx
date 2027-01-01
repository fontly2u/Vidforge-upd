import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, RefreshCw } from 'lucide-react';
import { ConversionEventRecord } from '../../data/cmsTypes.ts';
import { listConversionEvents } from '../../services/cmsService.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { callIntegrationAction } from './adminApi.ts';

interface GscRow {
  keys?: string[];
  clicks?: number;
  impressions?: number;
  ctr?: number;
  position?: number;
}

export const AdminSearchPerformancePage: React.FC = () => {
  const { getIdToken } = useAuth();
  const [days, setDays] = useState(28);
  const [rows, setRows] = useState<GscRow[]>([]);
  const [gscError, setGscError] = useState('');
  const [loadingGsc, setLoadingGsc] = useState(false);
  const [events, setEvents] = useState<ConversionEventRecord[]>([]);

  useEffect(() => {
    void listConversionEvents(500).then(setEvents).catch(() => {});
  }, []);

  const loadGsc = async () => {
    const token = await getIdToken();
    if (!token) return;
    setLoadingGsc(true);
    setGscError('');
    try {
      const res = await callIntegrationAction<{ rows?: GscRow[] }>(token, 'gsc_performance', {
        days,
        dimensions: ['query', 'page'],
      });
      setRows(res.rows || []);
    } catch (err) {
      setGscError(err instanceof Error ? err.message : 'Google Search Console API not connected yet.');
    } finally {
      setLoadingGsc(false);
    }
  };

  const conversionSummary = useMemo(() => {
    const byArticle = new Map<string, { views: number; clicks: number; starts: number; completes: number }>();
    for (const ev of events) {
      const key = ev.articleSlug || 'unknown';
      const cur = byArticle.get(key) || { views: 0, clicks: 0, starts: 0, completes: 0 };
      if (ev.eventType === 'article_view') cur.views++;
      else if (ev.eventType === 'article_to_tool_click' || ev.eventType === 'tool_launch_from_article') cur.clicks++;
      else if (ev.eventType === 'tool_interaction_started') cur.starts++;
      else if (ev.eventType === 'tool_interaction_completed') cur.completes++;
      byArticle.set(key, cur);
    }
    return Array.from(byArticle.entries()).sort((a, b) => b[1].clicks - a[1].clicks);
  }, [events]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Search Performance &amp; Conversions</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Real Google Search Console metrics (when connected) alongside first-party non-PII article-to-tool conversion events.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white"
          >
            <option value={7}>Last 7 days</option>
            <option value={28}>Last 28 days</option>
            <option value={90}>Last 3 months</option>
            <option value={180}>Last 6 months</option>
          </select>
          <button
            type="button"
            disabled={loadingGsc}
            onClick={() => void loadGsc()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingGsc ? 'animate-spin' : ''}`} />
            Fetch GSC Data
          </button>
        </div>
      </div>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6">
        <h2 className="text-base font-semibold text-white">Google Search Console Queries &amp; Pages</h2>
        {gscError ? (
          <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
            {gscError}
          </div>
        ) : rows.length === 0 ? (
          <p className="mt-3 text-xs text-zinc-400">
            Click &ldquo;Fetch GSC Data&rdquo; once Search Console OAuth credentials are configured in Integrations. No simulated metrics are displayed.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="py-2 pr-4">Query / Page</th>
                  <th className="py-2 pr-4">Clicks</th>
                  <th className="py-2 pr-4">Impressions</th>
                  <th className="py-2 pr-4">CTR</th>
                  <th className="py-2">Avg Pos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {rows.slice(0, 50).map((r, idx) => (
                  <tr key={idx}>
                    <td className="py-2 pr-4 text-white">{(r.keys || []).join(' · ')}</td>
                    <td className="py-2 pr-4 text-zinc-300">{r.clicks ?? 0}</td>
                    <td className="py-2 pr-4 text-zinc-300">{r.impressions ?? 0}</td>
                    <td className="py-2 pr-4 text-zinc-300">{((r.ctr || 0) * 100).toFixed(1)}%</td>
                    <td className="py-2 text-zinc-400">{(r.position || 0).toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6">
        <div className="flex items-center gap-2 text-base font-semibold text-white">
          <BarChart3 className="h-4 w-4 text-emerald-400" />
          Article → Tool Conversion Intelligence (Firestore Events)
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800 uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="py-2 pr-4">Article Slug</th>
                <th className="py-2 pr-4">Views</th>
                <th className="py-2 pr-4">Tool Clicks</th>
                <th className="py-2 pr-4">Tool Starts</th>
                <th className="py-2">Completions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {conversionSummary.map(([slug, stats]) => (
                <tr key={slug}>
                  <td className="py-2 pr-4 font-medium text-white">/blog/{slug}</td>
                  <td className="py-2 pr-4 text-zinc-300">{stats.views}</td>
                  <td className="py-2 pr-4 text-emerald-400 font-medium">{stats.clicks}</td>
                  <td className="py-2 pr-4 text-zinc-300">{stats.starts}</td>
                  <td className="py-2 text-zinc-300">{stats.completes}</td>
                </tr>
              ))}
              {conversionSummary.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-zinc-400">
                    No conversion events recorded yet. Events fire automatically when readers view published articles and click VidForge tool CTAs.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
