import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { CONTENT_CLUSTERS, ClusterKey, EditorialCalendarItem } from '../../data/cmsTypes.ts';
import {
  deleteEditorialCalendarItem,
  listEditorialCalendar,
  saveEditorialCalendarItem,
} from '../../services/cmsService.ts';
import { StatusPill } from './AdminDashboardPage.tsx';

export const AdminEditorialCalendarPage: React.FC = () => {
  const [items, setItems] = useState<EditorialCalendarItem[]>([]);
  const [title, setTitle] = useState('');
  const [itemType, setItemType] = useState<EditorialCalendarItem['itemType']>('new_article');
  const [clusterKey, setClusterKey] = useState<ClusterKey>('A');
  const [targetDate, setTargetDate] = useState(new Date().toISOString().slice(0, 10));
  const [priority, setPriority] = useState<EditorialCalendarItem['priority']>('medium');

  const load = async () => {
    setItems(
      (await listEditorialCalendar().catch(() => [])).sort((a, b) =>
        (a.targetDate || '').localeCompare(b.targetDate || '')
      )
    );
  };

  useEffect(() => {
    void load();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await saveEditorialCalendarItem({
      title: title.trim(),
      itemType,
      status: 'planned',
      priority,
      clusterKey,
      targetDate,
      notes: '',
    });
    setTitle('');
    await load();
  };

  const clusterCounts = Object.keys(CONTENT_CLUSTERS).map((k) => ({
    key: k as ClusterKey,
    label: CONTENT_CLUSTERS[k as ClusterKey].label.split(' — ')[0],
    count: items.filter((i) => i.clusterKey === k).length,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Editorial Calendar</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Schedule new guides and content refreshes while monitoring topic-cluster balance.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {clusterCounts.map((c) => (
          <div key={c.key} className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 text-center">
            <div className="text-[11px] text-zinc-400">{c.label}</div>
            <div className="mt-1 text-xl font-bold text-white">{c.count}</div>
          </div>
        ))}
      </div>

      <form onSubmit={handleAdd} className="grid gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 sm:grid-cols-5">
        <input
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Article or refresh task..."
          className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white sm:col-span-2"
        />
        <select
          value={itemType}
          onChange={(e) => setItemType(e.target.value as EditorialCalendarItem['itemType'])}
          className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
        >
          <option value="new_article">New Article</option>
          <option value="content_refresh">Content Refresh</option>
          <option value="seasonal">Seasonal</option>
        </select>
        <select
          value={clusterKey}
          onChange={(e) => setClusterKey(e.target.value as ClusterKey)}
          className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
        >
          {Object.values(CONTENT_CLUSTERS).map((c) => (
            <option key={c.key} value={c.key}>{c.key === 'general' ? 'General' : `Cluster ${c.key}`}</option>
          ))}
        </select>
        <div className="flex gap-2">
          <input
            type="date"
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
            className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-2 py-2 text-xs text-white"
          />
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as EditorialCalendarItem['priority'])}
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-2 py-2 text-xs text-white"
          >
            <option value="low">Low</option>
            <option value="medium">Med</option>
            <option value="high">High</option>
          </select>
        </div>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 sm:col-span-5 sm:justify-self-start"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Calendar Item
        </button>
      </form>

      <div className="divide-y divide-zinc-800 rounded-2xl border border-zinc-800 bg-zinc-900/50">
        {items.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-400">No editorial tasks scheduled yet.</div>
        ) : (
          items.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-4 p-4 text-xs">
              <div>
                <div className="font-semibold text-white">{item.title}</div>
                <div className="text-zinc-500">
                  {item.targetDate} · {item.itemType.replace(/_/g, ' ')} · Cluster {item.clusterKey} · {item.priority} priority
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StatusPill status={item.status} />
                <button
                  type="button"
                  onClick={() => void deleteEditorialCalendarItem(item.id).then(load)}
                  className="rounded p-1 text-zinc-500 hover:text-red-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
