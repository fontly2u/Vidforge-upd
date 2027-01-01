import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Clock, FolderOpen, Tag as TagIcon, User } from 'lucide-react';
import { ArticleRecord, AuthorRecord, CategoryRecord, TagRecord } from '../../data/cmsTypes.ts';
import { listAuthors, listCategories, listPublishedArticles, listTags } from '../../services/cmsService.ts';
import { useBlogInitialData } from './BlogDataContext.tsx';

interface BlogTaxonomyPageProps {
  mode: 'category' | 'tag' | 'author';
}

export const BlogTaxonomyPage: React.FC<BlogTaxonomyPageProps> = ({ mode }) => {
  const { slug = '' } = useParams();
  const initialData = useBlogInitialData();
  const [articles, setArticles] = useState<ArticleRecord[]>(initialData?.articles ?? []);
  const [category, setCategory] = useState<CategoryRecord | null>(
    initialData?.categories?.find((c) => c.slug === slug) ?? null
  );
  const [tag, setTag] = useState<TagRecord | null>(initialData?.tags?.find((t) => t.slug === slug) ?? null);
  const [author, setAuthor] = useState<AuthorRecord | null>(
    initialData?.authors?.find((a) => a.slug === slug) ?? null
  );
  const [loading, setLoading] = useState(!initialData?.articles);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const all = await listPublishedArticles(60);
        if (!active) return;
        const filtered = all.filter((a) => {
          if (mode === 'category') return a.categorySlug === slug;
          if (mode === 'tag') return (a.tagSlugs || []).includes(slug);
          return (a.authorSlug || 'vidforge-editorial') === slug;
        });
        setArticles(filtered);
        if (mode === 'category') {
          const cats = await listCategories();
          if (active) setCategory(cats.find((c) => c.slug === slug) ?? null);
        } else if (mode === 'tag') {
          const tags = await listTags();
          if (active) setTag(tags.find((t) => t.slug === slug) ?? null);
        } else {
          const authors = await listAuthors();
          if (active) setAuthor(authors.find((a) => a.slug === slug) ?? null);
        }
      } catch {
        // Keep graceful state
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [mode, slug]);

  const title =
    mode === 'category'
      ? category?.name || slug.replace(/-/g, ' ')
      : mode === 'tag'
        ? `#${tag?.name || slug}`
        : author?.name || (slug === 'vidforge-editorial' ? 'VidForge Editorial' : slug.replace(/-/g, ' '));

  const description =
    mode === 'category'
      ? category?.description || `Published VidForge guides in the ${title} category.`
      : mode === 'tag'
        ? tag?.description || `Guides tagged with ${title}.`
        : author?.bio || 'Editorial team authoring practical YouTube creator and SEO workflow guides on VidForge.';

  const Icon = mode === 'category' ? FolderOpen : mode === 'tag' ? TagIcon : User;

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
        <Link to="/blog" className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-emerald-300">
          <ArrowLeft className="h-3.5 w-3.5" />
          All Guides
        </Link>

        <header className="mt-6 border-b border-zinc-800/80 pb-8">
          <div className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 text-xs font-medium text-emerald-300">
            <Icon className="h-3.5 w-3.5" />
            {mode === 'category' ? 'Category' : mode === 'tag' ? 'Topic Tag' : author?.roleTitle || 'Author'}
          </div>
          <h1 className="mt-4 text-3xl font-bold capitalize text-white sm:text-4xl">{title}</h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-400">{description}</p>
        </header>

        {loading && !articles.length ? (
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {[1, 2].map((n) => (
              <div key={n} className="h-44 animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900/50" />
            ))}
          </div>
        ) : articles.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-10 text-center">
            <p className="text-sm text-zinc-400">No published articles found here yet.</p>
            <Link to="/blog" className="mt-4 inline-block text-sm font-medium text-emerald-400 hover:underline">
              Browse all guides
            </Link>
          </div>
        ) : (
          <div className="mt-8 grid gap-5 sm:grid-cols-2">
            {articles.map((article) => (
              <article
                key={article.id}
                className="flex flex-col rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-6 hover:border-zinc-700"
              >
                <div className="mb-2 flex items-center gap-2 text-xs text-zinc-500">
                  <Clock className="h-3 w-3" />
                  <span>{article.readingTimeMinutes || 4} min read</span>
                </div>
                <h2 className="text-lg font-semibold text-white">
                  <Link to={`/blog/${article.slug}`} className="hover:text-emerald-300">
                    {article.title}
                  </Link>
                </h2>
                <p className="mt-2 flex-1 text-sm text-zinc-400 line-clamp-3">{article.excerpt}</p>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
