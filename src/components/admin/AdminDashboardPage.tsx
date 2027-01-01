import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  FileText,
  Lightbulb,
  Plug,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  ArticleRecord,
  ContentOpportunityRecord,
  ConversionEventRecord,
  IntegrationStatusItem,
  TopicRegistryEntry,
} from '../../data/cmsTypes.ts';
import {
  listAllArticlesAdmin,
  listContentOpportunities,
  listConversionEvents,
  listTopicRegistry,
} from '../../services/cmsService.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { fetchIntegrationStatus } from './adminApi.ts';

export const AdminDashboardPage: React.FC = () => {
  const { getIdToken } = useAuth();
  const [articles, setArticles] = useState<ArticleRecord[]>([]);
  const [opportunities, setOpportunities] = useState<ContentOpportunityRecord[]>([]);
  const [registry, setRegistry] = useState<TopicRegistryEntry[]>([]);
  const [events, setEvents] = useState<ConversionEventRecord[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationStatusItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        setLoading(true);
        const [arts, opps, reg, evs] = await Promise.all([
          listAllArticlesAdmin(200),
          listContentOpportunities(150),
          listTopicRegistry(250),
          listConversionEvents(500),
        ]);
        if (!active) return;
        setArticles(arts);
        setOpportunities(opps);
        setRegistry(reg);
        setEvents(evs);

        const token = await getIdToken();
        if (token) {
          const intRes = await fetchIntegrationStatus(token).catch(() => null);
          if (active && intRes?.integrations) {
            setIntegrations(intRes.integrations);
          }
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load dashboard data.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [getIdToken]);

  const counts = {
    published: articles.filter((a) => a.status === 'published').length,
    draft: articles.filter((a) => a.status === 'draft' || a.status === 'researching').length,
    review: articles.filter((a) => a.status === 'in_review' || a.status === 'approved').length,
    scheduled: articles.filter((a) => a.status === 'scheduled').length,
    toolClicks: events.filter((e) => e.eventType === 'article_to_tool_click').length,
    toolCompletes: events.filter((e) => e.eventType === 'tool_interaction_completed').length,
    articleViews: events.filter((e) => e.eventType === 'article_view').length,
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Growth Intelligence Dashboard</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Live Firestore counts only — zero simulated rankings, traffic, or volume figures.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/admin/content-autopilot"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            <Sparkles className="h-3.5 w-3.5" />
            New via Autopilot
          </Link>
          <Link
            to="/admin/articles/new"
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-800"
          >
            <FileText className="h-3.5 w-3.5" />
            Write Article
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900/50" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard label="Published Articles" value={counts.published} sub={`${counts.scheduled} scheduled`} icon={FileText} />
          <MetricCard label="Drafts / In Review" value={counts.draft + counts.review} sub={`${counts.review} awaiting approval`} icon={ShieldCheck} />
          <MetricCard label="Topic Registry" value={registry.length} sub={`${opportunities.length} saved opportunities`} icon={Lightbulb} />
          <MetricCard label="Article → Tool Clicks" value={counts.toolClicks} sub={`${counts.articleViews} views · ${counts.toolCompletes} completions`} icon={BarChart3} />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Recent Articles</h2>
            <Link to="/admin/articles" className="text-xs text-emerald-400 hover:underline">
              View all
            </Link>
          </div>
          {articles.length === 0 ? (
            <p className="mt-4 text-sm text-zinc-400">
              No articles in Firestore yet. Start in Content Intelligence or Content Autopilot to draft your first people-first guide.
            </p>
          ) : (
            <div className="mt-4 divide-y divide-zinc-800/80">
              {articles.slice(0, 6).map((a) => (
                <Link
                  key={a.id}
                  to={`/admin/articles/${a.id}`}
                  className="flex items-center justify-between py-3 text-sm hover:text-emerald-300"
                >
                  <div className="min-w-0 pr-3">
                    <div className="truncate font-medium text-zinc-100">{a.title}</div>
                    <div className="text-xs text-zinc-500">
                      /{a.slug} · {a.wordCount || 0} words
                    </div>
                  </div>
                  <StatusPill status={a.status} />
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold text-white">
              <Plug className="h-4 w-4 text-zinc-400" />
              Google &amp; Service Connections
            </h2>
            <Link to="/admin/integrations" className="text-xs text-emerald-400 hover:underline">
              Setup guide
            </Link>
          </div>
          <div className="mt-4 space-y-3">
            {integrations.length === 0 ? (
              <p className="text-sm text-zinc-400">
                Checking server-side integration status...
              </p>
            ) : (
              integrations.map((intg) => (
                <div
                  key={intg.providerId}
                  className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/60 px-3.5 py-2.5"
                >
                  <div>
                    <div className="text-xs font-medium text-zinc-100">{intg.name}</div>
                    <div className="text-[11px] text-zinc-500 line-clamp-1">{intg.note}</div>
                  </div>
                  <span
                    className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                      intg.status === 'connected'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {intg.status.replace(/_/g, ' ')}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-6">
        <h2 className="text-sm font-semibold text-white">Duplicate-Content Prevention Active</h2>
        <p className="mt-1 text-xs text-zinc-400">
          Every new topic and draft is checked against all existing articles (published, draft, in review, scheduled, unpublished) and the persistent Content-Topic Registry ({registry.length} tracked entries) before generation, scheduling, or publishing.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link
            to="/admin/content-intelligence"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:underline"
          >
            Inspect Topic Registry
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <Link
            to="/admin/content-updates"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:underline"
          >
            Scan for Content Overlaps
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </section>
    </div>
  );
};

const MetricCard: React.FC<{
  label: string;
  value: number;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
}> = ({ label, value, sub, icon: Icon }) => (
  <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5">
    <div className="flex items-center justify-between text-xs text-zinc-400">
      <span>{label}</span>
      <Icon className="h-4 w-4 text-zinc-500" />
    </div>
    <div className="mt-2 text-3xl font-bold text-white">{value}</div>
    <div className="mt-1 text-xs text-zinc-500">{sub}</div>
  </div>
);

export const StatusPill: React.FC<{ status: string }> = ({ status }) => {
  const styles: Record<string, string> = {
    published: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25',
    approved: 'bg-sky-500/15 text-sky-300 border-sky-500/25',
    scheduled: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/25',
    in_review: 'bg-amber-500/15 text-amber-300 border-amber-500/25',
    draft: 'bg-zinc-800 text-zinc-300 border-zinc-700',
    researching: 'bg-violet-500/15 text-violet-300 border-violet-500/25',
    unpublished: 'bg-orange-500/15 text-orange-300 border-orange-500/25',
    archived: 'bg-zinc-900 text-zinc-500 border-zinc-800',
  };
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
        styles[status] || styles.draft
      }`}
    >
      {status.replace(/_/g, ' ')}
    </span>
  );
};
