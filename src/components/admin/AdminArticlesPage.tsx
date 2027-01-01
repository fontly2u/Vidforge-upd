import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Archive, ExternalLink, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { ArticleRecord, ArticleStatus } from '../../data/cmsTypes.ts';
import { deleteArticleAdmin, listAllArticlesAdmin, saveArticleAdmin } from '../../services/cmsService.ts';
import { StatusPill } from './AdminDashboardPage.tsx';

export const AdminArticlesPage: React.FC = () => {
  const [articles, setArticles] = useState<ArticleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ArticleStatus>('all');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    try {
      setLoading(true);
      setError('');
      const rows = await listAllArticlesAdmin(200);
      setArticles(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load articles.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return articles.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.slug.toLowerCase().includes(q) ||
        a.primaryKeyword.toLowerCase().includes(q)
      );
    });
  }, [articles, search, statusFilter]);

  const handleQuickStatus = async (article: ArticleRecord, nextStatus: ArticleStatus) => {
    try {
      setError('');
      await saveArticleAdmin(
        { ...article, status: nextStatus },
        { changeNote: `Status changed to ${nextStatus} from Articles list` }
      );
      setMessage(`Updated "${article.title}" to ${nextStatus}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update article.');
    }
  };

  const handleDelete = async (article: ArticleRecord) => {
    const confirmed = window.confirm(`Permanently delete "${article.title}"? This cannot be undone.`);
    if (!confirmed) return;
    try {
      await deleteArticleAdmin(article.id, article.title);
      setMessage(`Deleted "${article.title}".`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete article.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Articles</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Manage drafts, reviews, scheduled posts, and published guides.
          </p>
        </div>
        <Link
          to="/admin/articles/new"
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
        >
          <Plus className="h-4 w-4" />
          New Article
        </Link>
      </div>

      {message && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
          {error}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, slug, or keyword..."
            className="w-full rounded-xl border border-zinc-800 bg-zinc-900 py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder-zinc-500 focus:border-emerald-500/60 focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | ArticleStatus)}
          className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-200 focus:border-emerald-500/60 focus:outline-none"
        >
          <option value="all">All statuses ({articles.length})</option>
          <option value="draft">Draft</option>
          <option value="researching">Researching</option>
          <option value="in_review">In Review</option>
          <option value="approved">Approved</option>
          <option value="scheduled">Scheduled</option>
          <option value="published">Published</option>
          <option value="unpublished">Unpublished</option>
          <option value="archived">Archived</option>
        </select>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/50">
        {loading ? (
          <div className="p-8 text-center text-sm text-zinc-400">Loading articles...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-400">
            No articles found. Create your first guide or use Content Autopilot.
          </div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-800 text-[11px] uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-4 py-3 font-medium">Title / Slug</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Duplicate Check</th>
                <th className="px-4 py-3 font-medium">Words</th>
                <th className="px-4 py-3 font-medium">Updated</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {filtered.map((a) => (
                <tr key={a.id} className="hover:bg-zinc-800/30">
                  <td className="px-4 py-3">
                    <Link to={`/admin/articles/${a.id}`} className="font-medium text-white hover:text-emerald-300">
                      {a.title}
                    </Link>
                    <div className="text-xs text-zinc-500">
                      /{a.slug} {a.primaryKeyword ? `· ${a.primaryKeyword}` : ''}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <StatusPill status={a.status} />
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {!a.duplicateCheck ? (
                      <span className="text-zinc-500">Not run</span>
                    ) : a.duplicateCheck.decision === 'block_duplicate' ? (
                      <span className="text-red-300 font-medium">
                        High ({a.duplicateCheck.overallRiskScore})
                      </span>
                    ) : a.duplicateCheck.decision === 'warn_update_existing' ? (
                      <span className="text-amber-300 font-medium">
                        Overlap ({a.duplicateCheck.overallRiskScore})
                      </span>
                    ) : (
                      <span className="text-emerald-400">Clear ({a.duplicateCheck.overallRiskScore})</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-zinc-400">{a.wordCount || 0}</td>
                  <td className="px-4 py-3 text-xs text-zinc-400">
                    {a.updatedAtIso ? new Date(a.updatedAtIso).toLocaleDateString() : '—'}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <a
                        href={`/blog/${a.slug}?previewId=${encodeURIComponent(a.id)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Preview"
                        className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                      {a.status === 'archived' ? (
                        <button
                          type="button"
                          onClick={() => void handleQuickStatus(a, 'draft')}
                          title="Restore to Draft"
                          className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-emerald-300"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleQuickStatus(a, 'archived')}
                          title="Archive"
                          className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-amber-300"
                        >
                          <Archive className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDelete(a)}
                        title="Delete"
                        className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
