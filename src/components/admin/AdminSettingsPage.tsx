import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { AdminUserRecord, SeoSettingsRecord } from '../../data/cmsTypes.ts';
import { getSeoSettings, listAdminUsers, saveSeoSettings } from '../../services/cmsService.ts';

export const AdminSettingsPage: React.FC = () => {
  const [settings, setSettings] = useState<SeoSettingsRecord>({
    siteUrl: 'https://vidforgehq.netlify.app',
    defaultAuthorName: 'VidForge Editorial',
    defaultOgImageUrl: 'https://vidforgehq.netlify.app/pwa-512x512.png',
    duplicateWarnThreshold: 40,
    duplicateBlockThreshold: 68,
    requireHumanApproval: true,
  });
  const [admins, setAdmins] = useState<AdminUserRecord[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    void Promise.all([getSeoSettings(), listAdminUsers().catch(() => [])]).then(([s, a]) => {
      setSettings(s);
      setAdmins(a);
    });
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage('');
    setError('');
    try {
      await saveSeoSettings(settings);
      setMessage('Global SEO and duplicate-prevention thresholds saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save settings.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Settings</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Configure canonical site defaults, duplicate-content thresholds, and review policies.
        </p>
      </div>

      {message && <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">{message}</div>}
      {error && <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">{error}</div>}

      <form onSubmit={handleSave} className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 max-w-2xl">
        <div>
          <label className="text-xs text-zinc-400">Canonical Production Site URL</label>
          <input
            type="url"
            value={settings.siteUrl}
            onChange={(e) => setSettings({ ...settings, siteUrl: e.target.value })}
            className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
          />
        </div>
        <div>
          <label className="text-xs text-zinc-400">Default Author Name</label>
          <input
            type="text"
            value={settings.defaultAuthorName}
            onChange={(e) => setSettings({ ...settings, defaultAuthorName: e.target.value })}
            className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="text-xs text-zinc-400">Duplicate Warning Threshold (0–100)</label>
            <input
              type="number"
              min={20}
              max={85}
              value={settings.duplicateWarnThreshold}
              onChange={(e) => setSettings({ ...settings, duplicateWarnThreshold: Number(e.target.value) })}
              className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="text-xs text-zinc-400">Duplicate Block Threshold (0–100)</label>
            <input
              type="number"
              min={40}
              max={95}
              value={settings.duplicateBlockThreshold}
              onChange={(e) => setSettings({ ...settings, duplicateBlockThreshold: Number(e.target.value) })}
              className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
            />
          </div>
        </div>
        <label className="flex items-center gap-2 text-xs text-zinc-300">
          <input
            type="checkbox"
            checked={settings.requireHumanApproval}
            onChange={(e) => setSettings({ ...settings, requireHumanApproval: e.target.checked })}
          />
          Require explicit human approval before publishing AI-assisted drafts
        </label>
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
        >
          <Save className="h-3.5 w-3.5" />
          Save Settings
        </button>
      </form>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 max-w-2xl">
        <h2 className="text-sm font-semibold text-white">Authorized Administrators</h2>
        <p className="mt-1 text-xs text-zinc-500">
          Administrator access is enforced server-side via the verified <code className="text-zinc-300">ADMIN_EMAILS</code> allowlist.
        </p>
        {admins.length > 0 && (
          <div className="mt-3 divide-y divide-zinc-800 text-xs">
            {admins.map((a) => (
              <div key={a.uid} className="flex justify-between py-2">
                <span className="text-zinc-200">{a.email}</span>
                <span className="uppercase text-emerald-400">{a.role}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
