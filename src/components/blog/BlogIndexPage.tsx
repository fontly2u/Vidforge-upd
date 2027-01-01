import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Clock, Search, ArrowRight, Sparkles, Tag as TagIcon } from 'lucide-react';
import { ArticleRecord, CategoryRecord, CONTENT_CLUSTERS } from '../../data/cmsTypes.ts';
import { listCategories, listPublishedArticles } from '../../services/cmsService.ts';
import { useBlogInitialData } from './BlogDataContext.tsx';

export const BlogIndexPage: React.FC = () => {
  const initialData = useBlogInitialData();
  const [articles, setArticles] = useState<ArticleRecord[]>(initialData?.articles ?? []);
  const [categories, setCategories] = useState<CategoryRecord[]>(initialData?.categories ?? []);
  const [loading, setLoading] = useState(!initialData?.articles);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        setLoading(true);
        setError('');
        const [arts, cats] = await Promise.all([listPublishedArticles(60), listCategories()]);
        if (!active) return;
        setArticles(arts);
        setCategories(cats);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load guides right now.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles.filter((a) => {
      if (selectedCategory !== 'all' && a.categorySlug !== selectedCategory) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.excerpt.toLowerCase().includes(q) ||
        a.primaryKeyword.toLowerCase().includes(q) ||
        a.categoryName.toLowerCase().includes(q)
      );
    });
  }, [articles, searchQuery, selectedCategory]);

  const formatDate = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="border-b border-zinc-800/80 pb-10">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
            <BookOpen className="h-3.5 w-3.5" />
            VidForge Creator Guides
          </div>
          <h1 className="max-w-3xl text-3xl font-bold tracking-tight text-white sm:text-5xl">
            Practical YouTube SEO, Transcript &amp; Workflow Guides
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-zinc-400">
            Clear, tested playbooks written for creators using transcripts, thumbnails, titles, tags, and structured summaries to grow sustainably—no fluff or hype.
          </p>

          <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search guides by topic or keyword..."
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 py-2.5 pl-10 pr-4 text-sm text-zinc-100 placeholder-zinc-500 focus:border-emerald-500/60 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
              />
            </div>
            {categories.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    selectedCategory === 'all'
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                      : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                  }`}
                >
                  All Guides
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.slug}
                    type="button"
                    onClick={() => setSelectedCategory(cat.slug)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      selectedCategory === cat.slug
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                        : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {error && (
          <div className="mt-8 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
            Could not load live guides right now. All VidForge YouTube tools remain completely unaffected and ready to use.
          </div>
        )}

        {loading && !articles.length ? (
          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-60 animate-pulse rounded-2xl border border-zinc-800/80 bg-zinc-900/50" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="mt-12 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-10 text-center">
            <Sparkles className="mx-auto h-8 w-8 text-zinc-500" />
            <h2 className="mt-4 text-lg font-semibold text-white">
              {articles.length === 0 ? 'No guides published yet' : 'No guides match your filter'}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-zinc-400">
              {articles.length === 0
                ? 'Editorial guides are reviewed and approved before publication. In the meantime, explore VidForge’s free browser-based YouTube creator tools.'
                : 'Try clearing your search query or choosing another category.'}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              {articles.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('all');
                  }}
                  className="rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-2 text-sm font-medium text-zinc-100 hover:bg-zinc-700"
                >
                  Clear filters
                </button>
              )}
              <Link
                to="/tools"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                Explore All Tools
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        ) : (
          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((article) => {
              const cluster = CONTENT_CLUSTERS[article.clusterKey] || CONTENT_CLUSTERS.general;
              return (
                <article
                  key={article.id}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900/50 transition-colors hover:border-zinc-700"
                >
                  {article.featuredImageUrl && (
                    <Link to={`/blog/${article.slug}`} className="block aspect-video overflow-hidden bg-zinc-950">
                      <img
                        src={article.featuredImageUrl}
                        alt={article.featuredImageAlt || article.title}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                        loading="lazy"
                      />
                    </Link>
                  )}
                  <div className="flex flex-1 flex-col p-6">
                    <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                      {article.categorySlug ? (
                        <Link
                          to={`/blog/category/${article.categorySlug}`}
                          className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-medium text-emerald-300 hover:border-emerald-500/40"
                        >
                          {article.categoryName || article.categorySlug}
                        </Link>
                      ) : (
                        <span className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-medium text-zinc-300">
                          {cluster.label.split(' — ')[0]}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {article.readingTimeMinutes || 4} min read
                      </span>
                    </div>

                    <h2 className="text-lg font-semibold leading-snug text-white group-hover:text-emerald-300 transition-colors">
                      <Link to={`/blog/${article.slug}`}>{article.title}</Link>
                    </h2>

                    <p className="mt-2.5 flex-1 text-sm leading-relaxed text-zinc-400 line-clamp-3">
                      {article.excerpt || article.metaDescription}
                    </p>

                    <div className="mt-5 flex items-center justify-between border-t border-zinc-800/80 pt-4 text-xs text-zinc-500">
                      <span>{article.authorName || 'VidForge Editorial'}</span>
                      <span>{formatDate(article.publishedAt || article.updatedAtIso)}</span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <section className="mt-16 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-6 sm:p-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-white">Put these workflows into practice</h2>
              <p className="mt-1 text-sm text-zinc-400">
                Use VidForge’s free YouTube creator tools directly in your browser—no sign-up needed.
              </p>
            </div>
            <Link
              to="/tools"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-sm font-medium text-emerald-300 hover:bg-emerald-500/20"
            >
              Browse 5 Free Tools
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            {Object.values(CONTENT_CLUSTERS)
              .filter((c) => c.key !== 'general')
              .map((c) => (
                <span
                  key={c.key}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-1.5 text-xs text-zinc-300"
                >
                  <TagIcon className="h-3 w-3 text-zinc-500" />
                  {c.label}
                </span>
              ))}
          </div>
        </section>
      </div>
    </div>
  );
};
