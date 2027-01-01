import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { IntegrationStatusItem } from '../../data/cmsTypes.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { fetchIntegrationStatus } from './adminApi.ts';

export const AdminIntegrationsPage: React.FC = () => {
  const { getIdToken } = useAuth();
  const [items, setItems] = useState<IntegrationStatusItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    const token = await getIdToken();
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetchIntegrationStatus(token);
      setItems(res.integrations || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check integrations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Integrations &amp; Setup Status</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Live server-verified status only. Credentials stay strictly in server-side environment variables.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Recheck
        </button>
      </div>

      {error && <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">{error}</div>}

      <div className="grid gap-4 lg:grid-cols-2">
        {items.map((item) => (
          <div key={item.providerId} className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">{item.name}</h2>
              <span
                className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  item.status === 'connected'
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : item.status === 'permission_error'
                      ? 'bg-red-500/15 text-red-300'
                      : 'bg-amber-500/15 text-amber-300'
                }`}
              >
                {item.status.replace(/_/g, ' ')}
              </span>
            </div>
            <p className="text-xs text-zinc-300 leading-relaxed">{item.note}</p>
            {item.setupSteps?.length > 0 && (
              <ul className="list-disc pl-4 space-y-1 text-[11px] text-zinc-500">
                {item.setupSteps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
