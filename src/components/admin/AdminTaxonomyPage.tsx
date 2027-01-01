import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { AuthorRecord, CategoryRecord, CONTENT_CLUSTERS, ClusterKey, TagRecord } from '../../data/cmsTypes.ts';
import {
  deleteAuthor,
  deleteCategory,
  deleteTag,
  listAuthors,
  listCategories,
  listTags,
  saveAuthor,
  saveCategory,
  saveTag,
} from '../../services/cmsService.ts';
import { slugify } from '../../utils/sanitizeHtml.ts';

export const AdminTaxonomyPage: React.FC<{ mode: 'categories' | 'tags' | 'authors' }> = ({ mode }) => {
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [tags, setTags] = useState<TagRecord[]>([]);
  const [authors, setAuthors] = useState<AuthorRecord[]>([]);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [roleTitle, setRoleTitle] = useState('Editorial Contributor');
  const [clusterKey, setClusterKey] = useState<ClusterKey>('general');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = async () => {
    try {
      if (mode === 'categories') setCategories(await listCategories());
      else if (mode === 'tags') setTags(await listTags());
      else setAuthors(await listAuthors());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load records.');
    }
  };

  useEffect(() => {
    setError('');
    setMessage('');
    void load();
  }, [mode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setError('');
    try {
      if (mode === 'categories') {
        await saveCategory({ name, slug: slug || slugify(name), description, clusterKey });
      } else if (mode === 'tags') {
        await saveTag({ name, slug: slug || slugify(name), description });
      } else {
        await saveAuthor({ name, slug: slug || slugify(name), bio: description, roleTitle, avatarUrl: '', websiteUrl: '' });
      }
      setName('');
      setSlug('');
      setDescription('');
      setMessage(`Saved ${name}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this record?')) return;
    try {
      if (mode === 'categories') await deleteCategory(id);
      else if (mode === 'tags') await deleteTag(id);
      else await deleteAuthor(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const items = mode === 'categories' ? categories : mode === 'tags' ? tags : authors;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold capitalize text-white">{mode}</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Organize VidForge blog {mode} for clean navigation, SEO archives, and author attribution.
        </p>
      </div>

      {message && <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">{message}</div>}
      {error && <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">{error}</div>}

      <form onSubmit={handleSubmit} className="grid gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 sm:grid-cols-2">
        <div>
          <label className="text-xs text-zinc-400">Name</label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (!slug) setSlug(slugify(e.target.value));
            }}
            className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
          />
        </div>
        <div>
          <label className="text-xs text-zinc-400">Slug</label>
          <input
            type="text"
            value={slug}
            onChange={(e) => setSlug(slugify(e.target.value))}
            className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
          />
        </div>
        {mode === 'categories' && (
          <div>
            <label className="text-xs text-zinc-400">Cluster</label>
            <select
              value={clusterKey}
              onChange={(e) => setClusterKey(e.target.value as ClusterKey)}
              className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
            >
              {Object.values(CONTENT_CLUSTERS).map((c) => (
                <option key={c.key} value={c.key}>{c.label}</option>
              ))}
            </select>
          </div>
        )}
        {mode === 'authors' && (
          <div>
            <label className="text-xs text-zinc-400">Role Title</label>
            <input
              type="text"
              value={roleTitle}
              onChange={(e) => setRoleTitle(e.target.value)}
              className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
            />
          </div>
        )}
        <div className="sm:col-span-2">
          <label className="text-xs text-zinc-400">{mode === 'authors' ? 'Bio' : 'Description'}</label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
          />
        </div>
        <div className="sm:col-span-2">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" />
            Save {mode === 'categories' ? 'Category' : mode === 'tags' ? 'Tag' : 'Author'}
          </button>
        </div>
      </form>

      <div className="divide-y divide-zinc-800 rounded-2xl border border-zinc-800 bg-zinc-900/50">
        {items.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-400">No {mode} created yet.</div>
        ) : (
          items.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-4 p-4">
              <div>
                <div className="text-sm font-semibold text-white">{item.name}</div>
                <div className="text-xs text-zinc-500">/{item.slug}</div>
              </div>
              <button
                type="button"
                onClick={() => void handleDelete(item.id)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-red-300"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
