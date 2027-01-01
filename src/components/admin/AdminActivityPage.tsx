import React, { useEffect, useState } from 'react';
import { ActivityLogRecord } from '../../data/cmsTypes.ts';
import { listActivityLogs } from '../../services/cmsService.ts';

export const AdminActivityPage: React.FC = () => {
  const [logs, setLogs] = useState<ActivityLogRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void listActivityLogs(120)
      .then(setLogs)
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Activity &amp; Audit Log</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Immutable log of publishes, settings changes, topic discoveries, and duplicate-content overrides.
        </p>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/50">
        {loading ? (
          <div className="p-8 text-center text-sm text-zinc-400">Loading audit logs...</div>
        ) : logs.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-400">No admin activity recorded yet.</div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800 uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Summary</th>
                <th className="px-4 py-3">Actor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-3 whitespace-nowrap text-zinc-500">
                    {l.createdAtIso ? new Date(l.createdAtIso).toLocaleString() : '—'}
                  </td>
                  <td className="px-4 py-3 font-mono text-emerald-300">{l.action}</td>
                  <td className="px-4 py-3 text-zinc-200">{l.summary}</td>
                  <td className="px-4 py-3 text-zinc-400">{l.actorEmail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
