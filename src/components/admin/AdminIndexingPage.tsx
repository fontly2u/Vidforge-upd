import React, { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Globe, RefreshCw, XCircle } from 'lucide-react';
import { IndexingRecord } from '../../data/cmsTypes.ts';
import { listIndexingRecords } from '../../services/cmsService.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { GrowthDiagnosticsResult, callIntegrationAction, runLiveDiagnostics } from './adminApi.ts';
import { StatusPill } from './AdminDashboardPage.tsx';

export const AdminIndexingPage: React.FC = () => {
  const { getIdToken } = useAuth();
  const [records, setRecords] = useState<IndexingRecord[]>([]);
  const [diagnostics, setDiagnostics] = useState<GrowthDiagnosticsResult | null>(null);
  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    void listIndexingRecords().then(setRecords).catch(() => {});
  }, []);

  const handleDiagnostics = async () => {
    const token = await getIdToken();
    if (!token) return;
    setRunning(true);
    setError('');
    try {
      const res = await runLiveDiagnostics(token);
      setDiagnostics(res);
      setMessage('Live SSRF-safe diagnostics completed against vidforgehq.netlify.app.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Diagnostics failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleSubmitSitemap = async () => {
    const token = await getIdToken();
    if (!token) return;
    setSubmitting(true);
    setError('');
    setMessage('');
    try {
      await callIntegrationAction(token, 'gsc_submit_sitemap');
      setMessage('Submitted sitemap.xml via Google Search Console API.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sitemap submission unavailable.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Indexing &amp; Crawlability</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Verify robots.txt, sitemap.xml, feed.xml, and Search Console status honestly. Standard blogs never use Google&rsquo;s Indexing API.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={running}
            onClick={() => void handleDiagnostics()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${running ? 'animate-spin' : ''}`} />
            Run Live Diagnostics
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmitSitemap()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-800 disabled:opacity-50"
          >
            <Globe className="h-3.5 w-3.5" />
            Submit Sitemap (GSC)
          </button>
        </div>
      </div>

      {message && <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">{message}</div>}
      {error && <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">{error}</div>}

      <div className="flex flex-wrap gap-3 text-xs">
        <a href="/sitemap.xml" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-300 hover:border-zinc-700">
          /sitemap.xml <ExternalLink className="h-3 w-3" />
        </a>
        <a href="/feed.xml" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-300 hover:border-zinc-700">
          /feed.xml (RSS) <ExternalLink className="h-3 w-3" />
        </a>
        <a href="/robots.txt" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-300 hover:border-zinc-700">
          /robots.txt <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      {diagnostics && (
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <h2 className="font-semibold text-white">Live Endpoint Check ({diagnostics.siteUrl})</h2>
            <span className="text-zinc-500">{new Date(diagnostics.checkedAt).toLocaleString()}</span>
          </div>
          <div className="divide-y divide-zinc-800/70">
            {diagnostics.checks.map((c) => (
              <div key={c.name} className="flex items-center justify-between gap-4 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  {c.ok ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                  ) : (
                    <XCircle className="h-4 w-4 text-amber-400 shrink-0" />
                  )}
                  <div>
                    <div className="font-medium text-white">{c.name}</div>
                    <div className="text-zinc-500">{c.detail}</div>
                  </div>
                </div>
                <span className="font-mono text-zinc-400">{c.httpStatus ?? 'ERR'}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-zinc-800 uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="px-4 py-3">URL</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Sitemap</th>
              <th className="px-4 py-3">Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {records.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-3 font-medium text-white">{r.url}</td>
                <td className="px-4 py-3"><StatusPill status={r.status} /></td>
                <td className="px-4 py-3 text-zinc-400">{r.inSitemap ? 'Included' : 'Awaiting rebuild'}</td>
                <td className="px-4 py-3 text-zinc-500">{r.notes || r.warnings[0] || '—'}</td>
              </tr>
            ))}
            {records.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-zinc-400">
                  No published article indexing records yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
};
