import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  ChevronRight,
  Clock,
  ExternalLink,
  List,
  User,
  Wrench,
} from 'lucide-react';
import { ArticleRecord, CONTENT_CLUSTERS } from '../../data/cmsTypes.ts';
import { TOOLS_REGISTRY } from '../../data/tools.ts';
import { DEFAULT_SITE_URL, getConfiguredSiteUrl } from '../../data/seo.ts';
import { getArticleByIdAdmin, getPublishedArticleBySlug, listPublishedArticles } from '../../services/cmsService.ts';
import {
  extractToc,
  renderSafeMarkdown,
  sanitizeExistingHtml,
  sanitizeUrl,
} from '../../utils/sanitizeHtml.ts';
import { buildArticleCanonicalUrl, buildArticleJsonLd } from '../../utils/seoValidation.ts';
import { rememberArticleAttribution, trackArticleConversionEvent } from '../../utils/conversionAnalytics.ts';
import { useBlogInitialData } from './BlogDataContext.tsx';

function upsertMetaTag(attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(url: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', url);
}

function upsertArticleJsonLd(payload: Record<string, unknown> | null): void {
  if (typeof document === 'undefined') return;
  const existing = document.head.querySelectorAll('script[data-vidforge-article-ld="true"]');
  existing.forEach((n) => n.remove());
  if (!payload) return;
  const script = document.createElement('script');
  script.type = 'application/ld+json';
  script.setAttribute('data-vidforge-article-ld', 'true');
  script.textContent = JSON.stringify(payload).replace(/</g, '\\u003c');
  document.head.appendChild(script);
}

export const BlogArticlePage: React.FC = () => {
  const { slug = '' } = useParams();
  const [searchParams] = useSearchParams();
  const previewId = searchParams.get('previewId') || '';
  const isPreview = Boolean(previewId);

  const initialData = useBlogInitialData();
  const initialArticle =
    initialData?.article && initialData.article.slug === slug ? initialData.article : null;

  const [article, setArticle] = useState<ArticleRecord | null>(initialArticle);
  const [related, setRelated] = useState<ArticleRecord[]>(
    (initialData?.articles || []).filter((a) => a.slug !== slug).slice(0, 3)
  );
  const [loading, setLoading] = useState(!initialArticle);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        setLoading(!initialArticle);
        setNotFound(false);
        const found = previewId
          ? await getArticleByIdAdmin(previewId)
          : await getPublishedArticleBySlug(slug);
        if (!active) return;
        if (!found) {
          setNotFound(true);
          setArticle(null);
          return;
        }
        setArticle(found);
        if (!previewId && found.status === 'published') {
          void trackArticleConversionEvent('article_view', found.slug);
        }
        const allPublished = await listPublishedArticles(20);
        if (!active) return;
        const preferredSlugs = new Set(found.relatedArticleSlugs || []);
        const ranked = allPublished
          .filter((a) => a.slug !== found.slug)
          .sort((a, b) => {
            const aPref = preferredSlugs.has(a.slug) ? 2 : a.clusterKey === found.clusterKey ? 1 : 0;
            const bPref = preferredSlugs.has(b.slug) ? 2 : b.clusterKey === found.clusterKey ? 1 : 0;
            return bPref - aPref;
          });
        setRelated(ranked.slice(0, 3));
      } catch {
        if (active && !initialArticle) {
          setNotFound(true);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [slug, previewId, initialArticle]);

  const siteUrl = getConfiguredSiteUrl() || DEFAULT_SITE_URL;

  useEffect(() => {
    if (!article || typeof document === 'undefined') return;
    const title = article.seoTitle || `${article.title} | VidForge`;
    const desc = article.metaDescription || article.excerpt;
    const canonical = article.canonicalUrl || buildArticleCanonicalUrl(article.slug, siteUrl);
    const shouldNoindex = isPreview || article.status !== 'published' || article.noindex;

    document.title = title;
    upsertMetaTag('name', 'description', desc);
    upsertMetaTag('name', 'robots', shouldNoindex ? 'noindex,nofollow' : 'index,follow');
    upsertMetaTag('property', 'og:type', 'article');
    upsertMetaTag('property', 'og:title', article.ogTitle || title);
    upsertMetaTag('property', 'og:description', article.ogDescription || desc);
    upsertMetaTag('property', 'og:url', canonical);
    if (article.ogImageUrl || article.featuredImageUrl) {
      upsertMetaTag('property', 'og:image', article.ogImageUrl || article.featuredImageUrl);
    }
    upsertCanonical(canonical);

    if (!shouldNoindex) {
      upsertArticleJsonLd(buildArticleJsonLd(article, siteUrl));
    } else {
      upsertArticleJsonLd(null);
    }

    return () => {
      upsertArticleJsonLd(null);
    };
  }, [article, siteUrl, isPreview]);

  const sanitizedHtml = useMemo(() => {
    if (!article) return '';
    if (article.contentMarkdown?.trim()) {
      return renderSafeMarkdown(article.contentMarkdown);
    }
    return sanitizeExistingHtml(article.contentHtml || '');
  }, [article]);

  const toc = useMemo(() => extractToc(article?.contentMarkdown || ''), [article]);

  const recommendedTools = useMemo(() => {
    if (!article) return [];
    const ids = new Set(article.recommendedToolIds || []);
    if (ids.size === 0) {
      const clusterTool = CONTENT_CLUSTERS[article.clusterKey]?.primaryToolId;
      if (clusterTool) ids.add(clusterTool);
    }
    return TOOLS_REGISTRY.filter((t) => ids.has(t.id));
  }, [article]);

  const formatDate = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#09090b] px-4 py-16 text-zinc-100">
        <div className="mx-auto max-w-3xl space-y-4">
          <div className="h-6 w-40 animate-pulse rounded bg-zinc-800" />
          <div className="h-12 w-full animate-pulse rounded bg-zinc-800" />
          <div className="h-64 w-full animate-pulse rounded-xl bg-zinc-900" />
        </div>
      </div>
    );
  }

  if (notFound || !article) {
    return (
      <div className="min-h-screen bg-[#09090b] px-4 py-24 text-center text-zinc-100">
        <h1 className="text-3xl font-bold text-white">Article not found</h1>
        <p className="mt-3 text-sm text-zinc-400">
          This guide may have been unpublished, renamed, or does not exist yet.
        </p>
        <Link
          to="/blog"
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to VidForge Blog
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      {(isPreview || article.status !== 'published') && (
        <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-center text-xs font-medium text-amber-200">
          Preview Mode ({article.status}) — This page is marked <code>noindex,nofollow</code> and not publicly listed.
        </div>
      )}

      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
        <nav aria-label="Breadcrumb" className="mb-6 flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
          <Link to="/" className="hover:text-zinc-200">
            Home
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <Link to="/blog" className="hover:text-zinc-200">
            Blog
          </Link>
          {article.categorySlug && (
            <>
              <ChevronRight className="h-3.5 w-3.5" />
              <Link to={`/blog/category/${article.categorySlug}`} className="hover:text-zinc-200">
                {article.categoryName || article.categorySlug}
              </Link>
            </>
          )}
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="text-zinc-300 truncate max-w-[260px]">{article.title}</span>
        </nav>

        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_280px]">
          <article className="min-w-0">
            <header className="border-b border-zinc-800/80 pb-8">
              {article.categorySlug && (
                <Link
                  to={`/blog/category/${article.categorySlug}`}
                  className="inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300"
                >
                  {article.categoryName || article.categorySlug}
                </Link>
              )}

              <h1 className="mt-4 text-3xl font-bold tracking-tight text-white sm:text-4xl lg:text-[2.6rem] lg:leading-[1.15]">
                {article.title}
              </h1>

              {article.excerpt && (
                <p className="mt-4 text-lg leading-relaxed text-zinc-300">{article.excerpt}</p>
              )}

              <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-400">
                <Link
                  to={`/authors/${article.authorSlug || 'vidforge-editorial'}`}
                  className="inline-flex items-center gap-1.5 text-zinc-200 hover:text-emerald-300"
                >
                  <User className="h-3.5 w-3.5" />
                  {article.authorName || 'VidForge Editorial'}
                </Link>
                {(article.publishedAt || article.createdAtIso) && (
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" />
                    Published {formatDate(article.publishedAt || article.createdAtIso)}
                  </span>
                )}
                {article.updatedAtIso && article.updatedAtIso !== article.publishedAt && (
                  <span>Updated {formatDate(article.updatedAtIso)}</span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" />
                  {article.readingTimeMinutes || 4} min read
                </span>
              </div>
            </header>

            {article.featuredImageUrl && (
              <figure className="mt-8 overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-950">
                <img
                  src={article.featuredImageUrl}
                  alt={article.featuredImageAlt || article.title}
                  className="h-auto w-full object-cover"
                />
                {article.featuredImageCaption && (
                  <figcaption className="border-t border-zinc-800/80 px-4 py-2.5 text-xs text-zinc-400">
                    {article.featuredImageCaption}
                  </figcaption>
                )}
              </figure>
            )}

            <div
              className="prose prose-invert mt-8 max-w-none prose-headings:scroll-mt-24 prose-headings:font-semibold prose-headings:tracking-tight prose-a:text-emerald-400 prose-a:no-underline hover:prose-a:underline prose-code:rounded prose-code:bg-zinc-900 prose-code:px-1.5 prose-code:py-0.5 prose-code:text-emerald-300 prose-pre:border prose-pre:border-zinc-800 prose-pre:bg-zinc-950 prose-th:border prose-th:border-zinc-800 prose-td:border prose-td:border-zinc-800"
              dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
            />

            {recommendedTools.length > 0 && (
              <section className="mt-12 rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.04] p-6">
                <div className="mb-4 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-300">
                  <Wrench className="h-3.5 w-3.5" />
                  Related VidForge Tools
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {recommendedTools.map((tool) => (
                    <Link
                      key={tool.id}
                      to={tool.path}
                      onClick={() => {
                        rememberArticleAttribution(article.slug);
                        void trackArticleConversionEvent('article_to_tool_click', article.slug, tool.id);
                      }}
                      className="group flex flex-col justify-between rounded-xl border border-zinc-800 bg-zinc-900/90 p-4 transition-colors hover:border-emerald-500/50"
                    >
                      <div>
                        <div className="font-semibold text-white group-hover:text-emerald-300">
                          {tool.name}
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-zinc-400">{tool.description}</p>
                      </div>
                      <span className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                        Open free tool
                        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {article.faqs && article.faqs.length > 0 && (
              <section className="mt-12 border-t border-zinc-800/80 pt-8">
                <h2 className="text-2xl font-bold text-white">Frequently Asked Questions</h2>
                <div className="mt-5 space-y-4">
                  {article.faqs.map((faq, idx) => (
                    <details
                      key={`${faq.question}-${idx}`}
                      className="group rounded-xl border border-zinc-800 bg-zinc-900/50 p-5"
                      open={idx === 0}
                    >
                      <summary className="cursor-pointer list-none font-semibold text-zinc-100 group-hover:text-emerald-300">
                        {faq.question}
                      </summary>
                      <p className="mt-3 text-sm leading-relaxed text-zinc-400">{faq.answer}</p>
                    </details>
                  ))}
                </div>
              </section>
            )}

            {article.sources && article.sources.length > 0 && (
              <section className="mt-12 border-t border-zinc-800/80 pt-8">
                <h2 className="text-lg font-semibold text-white">Sources &amp; References</h2>
                <ul className="mt-4 space-y-2.5 text-sm text-zinc-400">
                  {article.sources.map((src, idx) => {
                    const safeHref = sanitizeUrl(src.url);
                    return (
                      <li key={`${src.url}-${idx}`} className="flex items-start gap-2">
                        <span className="text-zinc-600">{idx + 1}.</span>
                        <div>
                          {safeHref ? (
                            <a
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-emerald-400 hover:underline"
                            >
                              {src.title || safeHref}
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span>{src.title}</span>
                          )}
                          {src.publishedOrUpdatedDate && (
                            <span className="ml-2 text-xs text-zinc-500">
                              ({src.publishedOrUpdatedDate})
                            </span>
                          )}
                          {src.note && <p className="mt-0.5 text-xs text-zinc-500">{src.note}</p>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {article.tagSlugs && article.tagSlugs.length > 0 && (
              <div className="mt-10 flex flex-wrap gap-2 border-t border-zinc-800/80 pt-6">
                {article.tagSlugs.map((tagSlug) => (
                  <Link
                    key={tagSlug}
                    to={`/blog/tag/${tagSlug}`}
                    className="rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                  >
                    #{tagSlug}
                  </Link>
                ))}
              </div>
            )}

            {related.length > 0 && (
              <section className="mt-14 border-t border-zinc-800/80 pt-8">
                <h2 className="text-xl font-bold text-white">Related Guides</h2>
                <div className="mt-5 grid gap-4 sm:grid-cols-3">
                  {related.map((r) => (
                    <Link
                      key={r.id}
                      to={`/blog/${r.slug}`}
                      className="rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 transition-colors hover:border-zinc-700"
                    >
                      <div className="text-sm font-semibold text-white line-clamp-2">{r.title}</div>
                      <p className="mt-2 text-xs text-zinc-400 line-clamp-2">{r.excerpt}</p>
                    </Link>
                  ))}
                </div>
              </section>
            )}
          </article>

          <aside className="hidden lg:block">
            <div className="sticky top-24 space-y-6">
              {toc.length > 0 && (
                <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-5">
                  <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    <List className="h-3.5 w-3.5" />
                    On this page
                  </div>
                  <ul className="space-y-2 text-xs">
                    {toc.map((item) => (
                      <li key={item.id} className={item.level >= 3 ? 'pl-3' : ''}>
                        <a
                          href={`#${item.id}`}
                          className="block leading-snug text-zinc-400 hover:text-emerald-300"
                        >
                          {item.text}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-5">
                <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Author
                </div>
                <Link
                  to={`/authors/${article.authorSlug || 'vidforge-editorial'}`}
                  className="mt-2 block text-sm font-semibold text-white hover:text-emerald-300"
                >
                  {article.authorName || 'VidForge Editorial'}
                </Link>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                  Practical YouTube tooling and workflow guides focused on transparent, repeatable creator operations.
                </p>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
