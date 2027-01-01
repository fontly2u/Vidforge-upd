import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Eye,
  History,
  Save,
  Send,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  ArticleFaqItem,
  ArticleRecord,
  ArticleStatus,
  ArticleVersionRecord,
  AuthorRecord,
  CategoryRecord,
  CONTENT_CLUSTERS,
  ClusterKey,
  DuplicateCheckReport,
  QualityAuditResult,
  ResearchSourceItem,
  SearchIntent,
  TagRecord,
} from '../../data/cmsTypes.ts';
import { TOOLS_REGISTRY } from '../../data/tools.ts';
import { ToolId } from '../../types/index.ts';
import {
  getArticleByIdAdmin,
  listArticleVersions,
  listAuthors,
  listCategories,
  listTags,
  logAdminActivity,
  runDuplicateCheckAgainstDatabase,
  saveArticleAdmin,
} from '../../services/cmsService.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { countWords, estimateReadingTime, renderSafeMarkdown, slugify } from '../../utils/sanitizeHtml.ts';
import { evaluateAiSearchReadiness, validateArticleSeo } from '../../utils/seoValidation.ts';
import { AuditResponse, callGrowthAi } from './adminApi.ts';
import { DuplicateReportPanel } from './DuplicateReportPanel.tsx';
import { StatusPill } from './AdminDashboardPage.tsx';

function emptyDraft(): ArticleRecord {
  return {
    id: '',
    title: '',
    slug: '',
    excerpt: '',
    contentMarkdown: '',
    contentHtml: '',
    status: 'draft',
    primaryKeyword: '',
    secondaryKeywords: [],
    searchIntent: 'informational',
    clusterKey: 'general',
    authorSlug: 'vidforge-editorial',
    authorName: 'VidForge Editorial',
    categorySlug: '',
    categoryName: '',
    tagSlugs: [],
    recommendedToolIds: [],
    relatedArticleSlugs: [],
    featuredImageUrl: '',
    featuredImageAlt: '',
    featuredImageCaption: '',
    faqs: [],
    sources: [],
    seoTitle: '',
    metaDescription: '',
    canonicalUrl: '',
    ogTitle: '',
    ogDescription: '',
    ogImageUrl: '',
    noindex: false,
    faqSchemaEligible: false,
    readingTimeMinutes: 1,
    wordCount: 0,
    version: 1,
    aiGenerated: false,
    humanApprovedBy: '',
    humanApprovedAt: '',
    scheduledAt: '',
    publishedAt: '',
    qualityAudit: null,
    duplicateCheck: null,
    duplicateOverride: null,
    ownerUid: '',
  };
}

export const AdminArticleEditorPage: React.FC = () => {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const { user, getIdToken } = useAuth();

  const [draft, setDraft] = useState<ArticleRecord>(emptyDraft());
  const [secondaryText, setSecondaryText] = useState('');
  const [relatedText, setRelatedText] = useState('');
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [tags, setTags] = useState<TagRecord[]>([]);
  const [authors, setAuthors] = useState<AuthorRecord[]>([]);
  const [versions, setVersions] = useState<ArticleVersionRecord[]>([]);

  const [tab, setTab] = useState<'editor' | 'preview' | 'seo' | 'audit' | 'versions'>('editor');
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [checkingDup, setCheckingDup] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [dupReport, setDupReport] = useState<DuplicateCheckReport | null>(null);
  const [overrideAck, setOverrideAck] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [cats, tgs, auths] = await Promise.all([listCategories(), listTags(), listAuthors()]);
        if (!active) return;
        setCategories(cats);
        setTags(tgs);
        setAuthors(auths);

        if (!isNew && id) {
          setLoading(true);
          const found = await getArticleByIdAdmin(id);
          if (!active) return;
          if (!found) {
            setError('Article not found.');
          } else {
            setDraft(found);
            setSecondaryText((found.secondaryKeywords || []).join(', '));
            setRelatedText((found.relatedArticleSlugs || []).join(', '));
            setDupReport(found.duplicateCheck || null);
            const vers = await listArticleVersions(found.id).catch(() => []);
            if (active) setVersions(vers);
          }
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load editor data.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [id, isNew]);

  const updateField = <K extends keyof ArticleRecord>(key: K, value: ArticleRecord[K]) => {
    setDirty(true);
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const seoWarnings = useMemo(() => validateArticleSeo(draft), [draft]);
  const aiReadiness = useMemo(() => evaluateAiSearchReadiness(draft), [draft]);
  const previewHtml = useMemo(() => renderSafeMarkdown(draft.contentMarkdown || ''), [draft.contentMarkdown]);

  const parseList = (raw: string) =>
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const runDupCheck = async (): Promise<DuplicateCheckReport | null> => {
    if (!draft.title.trim()) {
      setError('Enter an article title before running duplicate detection.');
      return null;
    }
    setCheckingDup(true);
    setError('');
    try {
      const report = await runDuplicateCheckAgainstDatabase({
        excludeArticleId: draft.id || undefined,
        title: draft.title,
        primaryKeyword: draft.primaryKeyword,
        secondaryKeywords: parseList(secondaryText),
        searchIntent: draft.searchIntent,
        clusterKey: draft.clusterKey,
        contentMarkdown: draft.contentMarkdown,
      });
      setDupReport(report);
      return report;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Duplicate check failed.');
      return null;
    } finally {
      setCheckingDup(false);
    }
  };

  const handleSave = async (nextStatus?: ArticleStatus) => {
    const targetStatus = nextStatus || draft.status;
    if (!draft.title.trim()) {
      setError('Title is required.');
      return;
    }
    const slug = slugify(draft.slug || draft.title);
    if (!slug) {
      setError('A valid URL slug is required.');
      return;
    }

    setSaving(true);
    setError('');
    setMessage('');

    try {
      // Mandatory duplicate-content check before saving new, scheduling, or publishing
      let activeReport = dupReport;
      if (isNew || targetStatus === 'scheduled' || targetStatus === 'published' || !activeReport) {
        activeReport = await runDupCheck();
      }

      const needsOverride =
        activeReport &&
        (activeReport.decision === 'block_duplicate' ||
          (activeReport.decision === 'warn_update_existing' &&
            (targetStatus === 'scheduled' || targetStatus === 'published')));

      let duplicateOverride = draft.duplicateOverride || null;
      if (activeReport && needsOverride) {
        if (!overrideAck || overrideReason.trim().length < 8) {
          setError(
            activeReport.decision === 'block_duplicate'
              ? 'High duplicate risk detected. Review the matching content, check the acknowledgement box, and provide an explicit override reason (min 8 chars) to continue.'
              : 'Similar existing content found. Before scheduling or publishing, review matches and enter an override reason (min 8 chars) or update the existing article instead.'
          );
          setSaving(false);
          return;
        }
        duplicateOverride = {
          acknowledged: true,
          reason: overrideReason.trim().slice(0, 500),
          overriddenByEmail: user?.email || '',
          overriddenAt: new Date().toISOString(),
          matchedIds: activeReport.matches.map((m) => m.id),
        };
        await logAdminActivity(
          'duplicate_override_confirmed',
          `Admin overrode duplicate warning (${activeReport.overallRiskScore}/100) for "${draft.title}" (${targetStatus}): ${overrideReason.trim()}`,
          'article',
          draft.id || slug
        );
      }

      if (targetStatus === 'scheduled' && !draft.scheduledAt) {
        setError('Pick a scheduled date/time before setting status to Scheduled.');
        setSaving(false);
        return;
      }

      const nowIso = new Date().toISOString();
      const saved = await saveArticleAdmin(
        {
          ...draft,
          slug,
          status: targetStatus,
          secondaryKeywords: parseList(secondaryText),
          relatedArticleSlugs: parseList(relatedText),
          duplicateCheck: activeReport,
          duplicateOverride,
          humanApprovedBy:
            targetStatus === 'approved' || targetStatus === 'published' || targetStatus === 'scheduled'
              ? user?.email || draft.humanApprovedBy
              : draft.humanApprovedBy,
          humanApprovedAt:
            targetStatus === 'approved' || targetStatus === 'published' || targetStatus === 'scheduled'
              ? nowIso
              : draft.humanApprovedAt,
        },
        {
          changeNote:
            nextStatus && nextStatus !== draft.status
              ? `Status transition: ${draft.status} → ${targetStatus}`
              : 'Manual save from editor',
        }
      );

      setDraft(saved);
      setDirty(false);
      setMessage(`Saved "${saved.title}" (status: ${saved.status}, v${saved.version}).`);
      const vers = await listArticleVersions(saved.id).catch(() => []);
      setVersions(vers);
      if (isNew) {
        navigate(`/admin/articles/${saved.id}`, { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save article.');
    } finally {
      setSaving(false);
    }
  };

  const handleRunQualityAudit = async () => {
    const token = await getIdToken();
    if (!token) {
      setError('Admin session token missing.');
      return;
    }
    setAuditing(true);
    setError('');
    try {
      const res = await callGrowthAi<AuditResponse>(token, {
        action: 'audit_article',
        title: draft.title,
        primaryKeyword: draft.primaryKeyword,
        contentMarkdown: draft.contentMarkdown,
        sources: draft.sources,
      });
      const combined: QualityAuditResult = {
        ...res.audit,
        aiSearchChecks: aiReadiness,
      };
      updateField('qualityAudit', combined);
      setTab('audit');
      setMessage('Editorial quality audit completed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quality audit failed.');
    } finally {
      setAuditing(false);
    }
  };

  const insertSnippet = (snippet: string) => {
    updateField('contentMarkdown', `${draft.contentMarkdown}${draft.contentMarkdown ? '\n\n' : ''}${snippet}`);
  };

  const addFaq = () => {
    updateField('faqs', [...draft.faqs, { question: '', answer: '' }]);
  };

  const updateFaq = (idx: number, field: keyof ArticleFaqItem, val: string) => {
    const next = draft.faqs.map((f, i) => (i === idx ? { ...f, [field]: val } : f));
    updateField('faqs', next);
  };

  const addSource = () => {
    updateField('sources', [...draft.sources, { title: '', url: '', note: '' }]);
  };

  const updateSource = (idx: number, field: keyof ResearchSourceItem, val: string) => {
    const next = draft.sources.map((s, i) => (i === idx ? { ...s, [field]: val } : s));
    updateField('sources', next);
  };

  const toggleTool = (toolId: ToolId) => {
    const exists = draft.recommendedToolIds.includes(toolId);
    updateField(
      'recommendedToolIds',
      exists
        ? draft.recommendedToolIds.filter((t) => t !== toolId)
        : [...draft.recommendedToolIds, toolId]
    );
  };

  if (loading) {
    return <div className="py-12 text-center text-sm text-zinc-400">Loading editor...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-zinc-800 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Link to="/admin/articles" className="rounded-lg border border-zinc-800 p-2 text-zinc-400 hover:text-white">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-white truncate max-w-md">
                {isNew ? 'New Article' : draft.title || 'Edit Article'}
              </h1>
              <StatusPill status={draft.status} />
            </div>
            <p className="text-xs text-zinc-500">
              {countWords(draft.contentMarkdown)} words · {estimateReadingTime(draft.contentMarkdown)} min read · v{draft.version}
              {dirty ? ' · Unsaved changes' : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={checkingDup}
            onClick={() => void runDupCheck()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            {checkingDup ? 'Checking...' : 'Duplicate Check'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-700 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Draft'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave('published')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            Publish Now
          </button>
        </div>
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

      <DuplicateReportPanel
        report={dupReport}
        showOverrideControls
        overrideAcknowledged={overrideAck}
        overrideReason={overrideReason}
        onOverrideAcknowledgedChange={setOverrideAck}
        onOverrideReasonChange={setOverrideReason}
      />

      <div className="flex flex-wrap gap-1 border-b border-zinc-800">
        {[
          { id: 'editor', label: 'Write', icon: Save },
          { id: 'preview', label: 'Safe Preview', icon: Eye },
          { id: 'seo', label: `SEO & Metadata (${seoWarnings.length})`, icon: CheckCircle2 },
          { id: 'audit', label: 'Quality & AI Audit', icon: Sparkles },
          { id: 'versions', label: `Versions (${versions.length})`, icon: History },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-medium transition-colors ${
                tab === t.id
                  ? 'border-emerald-400 text-emerald-300'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          {tab === 'editor' && (
            <>
              <div className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5">
                <div>
                  <label className="text-xs font-medium text-zinc-300">Article Title (H1)</label>
                  <input
                    type="text"
                    value={draft.title}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateField('title', val);
                      if (isNew && !draft.slug) updateField('slug', slugify(val));
                    }}
                    placeholder="e.g., How to Export YouTube Transcripts as SRT and VTT"
                    className="mt-1.5 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm font-medium text-white focus:border-emerald-500/60 focus:outline-none"
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-medium text-zinc-300">URL Slug</label>
                    <input
                      type="text"
                      value={draft.slug}
                      onChange={(e) => updateField('slug', slugify(e.target.value))}
                      placeholder="how-to-export-youtube-transcripts"
                      className="mt-1.5 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-xs text-zinc-200 focus:border-emerald-500/60 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-zinc-300">Primary Keyword</label>
                    <input
                      type="text"
                      value={draft.primaryKeyword}
                      onChange={(e) => updateField('primaryKeyword', e.target.value)}
                      placeholder="youtube transcript export srt"
                      className="mt-1.5 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-xs text-zinc-200 focus:border-emerald-500/60 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-300">Excerpt / Direct Summary</label>
                  <textarea
                    rows={2}
                    value={draft.excerpt}
                    onChange={(e) => updateField('excerpt', e.target.value)}
                    placeholder="Concise 1–2 sentence practical answer shown on blog cards and article intro."
                    className="mt-1.5 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-200 focus:border-emerald-500/60 focus:outline-none"
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-zinc-300">Body Content (Markdown — XSS-sanitized on render)</label>
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    <button type="button" onClick={() => insertSnippet('## Section Heading\n\nWrite clear, direct content here.')} className="rounded bg-zinc-800 px-2 py-1 text-zinc-300 hover:bg-zinc-700">+ H2</button>
                    <button type="button" onClick={() => insertSnippet('### Subsection\n\nDetails...')} className="rounded bg-zinc-800 px-2 py-1 text-zinc-300 hover:bg-zinc-700">+ H3</button>
                    <button type="button" onClick={() => insertSnippet('- Point one\n- Point two')} className="rounded bg-zinc-800 px-2 py-1 text-zinc-300 hover:bg-zinc-700">+ List</button>
                    <button type="button" onClick={() => insertSnippet('1. First step\n2. Second step')} className="rounded bg-zinc-800 px-2 py-1 text-zinc-300 hover:bg-zinc-700">+ Steps</button>
                    <button type="button" onClick={() => insertSnippet('> Note: Verify key steps before publishing.')} className="rounded bg-zinc-800 px-2 py-1 text-zinc-300 hover:bg-zinc-700">+ Callout</button>
                    <button type="button" onClick={() => insertSnippet('[Try VidForge Transcript Generator](/tools/transcript-generator)')} className="rounded bg-zinc-800 px-2 py-1 text-emerald-300 hover:bg-zinc-700">+ Tool Link</button>
                  </div>
                </div>
                <textarea
                  rows={18}
                  value={draft.contentMarkdown}
                  onChange={(e) => updateField('contentMarkdown', e.target.value)}
                  placeholder="Start with a direct answer, then use H2/H3 headings, numbered steps, tables, and honest caveats..."
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-4 font-mono text-xs leading-relaxed text-zinc-200 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>

              <div className="grid gap-6 md:grid-cols-2">
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-white">FAQs</h2>
                    <button type="button" onClick={addFaq} className="text-xs text-emerald-400 hover:underline">
                      + Add FAQ
                    </button>
                  </div>
                  {draft.faqs.map((f, idx) => (
                    <div key={idx} className="space-y-1.5 rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                      <input
                        type="text"
                        value={f.question}
                        onChange={(e) => updateFaq(idx, 'question', e.target.value)}
                        placeholder="Question"
                        className="w-full bg-transparent text-xs font-medium text-white focus:outline-none"
                      />
                      <textarea
                        rows={2}
                        value={f.answer}
                        onChange={(e) => updateFaq(idx, 'answer', e.target.value)}
                        placeholder="Concise, direct answer"
                        className="w-full bg-transparent text-xs text-zinc-400 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => updateField('faqs', draft.faqs.filter((_, i) => i !== idx))}
                        className="text-[10px] text-red-400 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>

                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-white">Sources &amp; Citations</h2>
                    <button type="button" onClick={addSource} className="text-xs text-emerald-400 hover:underline">
                      + Add Source
                    </button>
                  </div>
                  {draft.sources.map((s, idx) => (
                    <div key={idx} className="space-y-1.5 rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                      <input
                        type="text"
                        value={s.title}
                        onChange={(e) => updateSource(idx, 'title', e.target.value)}
                        placeholder="Source title"
                        className="w-full bg-transparent text-xs font-medium text-white focus:outline-none"
                      />
                      <input
                        type="url"
                        value={s.url}
                        onChange={(e) => updateSource(idx, 'url', e.target.value)}
                        placeholder="https://support.google.com/..."
                        className="w-full bg-transparent text-xs text-emerald-400 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => updateField('sources', draft.sources.filter((_, i) => i !== idx))}
                        className="text-[10px] text-red-400 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === 'preview' && (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6">
              <div className="mb-4 text-xs text-zinc-500">
                Sanitized HTML preview (scripts, inline event handlers, and unsafe URLs are stripped).
              </div>
              <h1 className="text-3xl font-bold text-white">{draft.title || 'Untitled Article'}</h1>
              {draft.excerpt && <p className="mt-3 text-base text-zinc-300">{draft.excerpt}</p>}
              <div
                className="prose prose-invert mt-6 max-w-none prose-a:text-emerald-400"
                dangerouslySetInnerHTML={{ __html: previewHtml }}
              />
            </div>
          )}

          {tab === 'seo' && (
            <div className="space-y-5 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6">
              <h2 className="text-base font-semibold text-white">SEO &amp; OpenGraph Metadata</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-xs text-zinc-400">SEO Title ({(draft.seoTitle || draft.title).length} chars)</label>
                  <input
                    type="text"
                    value={draft.seoTitle}
                    onChange={(e) => updateField('seoTitle', e.target.value)}
                    className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-zinc-400">Canonical URL (auto if blank)</label>
                  <input
                    type="url"
                    value={draft.canonicalUrl}
                    onChange={(e) => updateField('canonicalUrl', e.target.value)}
                    className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs text-zinc-400">Meta Description ({(draft.metaDescription || draft.excerpt).length} chars)</label>
                <textarea
                  rows={2}
                  value={draft.metaDescription}
                  onChange={(e) => updateField('metaDescription', e.target.value)}
                  className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-xs text-zinc-400">Featured Image URL</label>
                  <input
                    type="url"
                    value={draft.featuredImageUrl}
                    onChange={(e) => updateField('featuredImageUrl', e.target.value)}
                    className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-zinc-400">Featured Image Alt Text</label>
                  <input
                    type="text"
                    value={draft.featuredImageAlt}
                    onChange={(e) => updateField('featuredImageAlt', e.target.value)}
                    className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-6 text-xs text-zinc-300">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.noindex}
                    onChange={(e) => updateField('noindex', e.target.checked)}
                  />
                  Mark noindex (exclude from sitemap &amp; search)
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.faqSchemaEligible}
                    onChange={(e) => updateField('faqSchemaEligible', e.target.checked)}
                  />
                  Emit FAQPage JSON-LD (only when visible FAQs match)
                </label>
              </div>
              {seoWarnings.length > 0 && (
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4 space-y-1.5 text-xs text-amber-100">
                  <div className="font-semibold">Advisory SEO Checks</div>
                  {seoWarnings.map((w, i) => (
                    <div key={i}>• [{w.field}] {w.message}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'audit' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5">
                <div>
                  <h2 className="text-base font-semibold text-white">Editorial Quality &amp; AI Search Readiness</h2>
                  <p className="text-xs text-zinc-400">
                    Advisory checks only — no checklist guarantees Google rankings or AI Overview citations.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={auditing}
                  onClick={() => void handleRunQualityAudit()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {auditing ? 'Auditing...' : 'Run Gemini Audit'}
                </button>
              </div>

              {draft.qualityAudit && (
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-3 text-xs">
                  <div className="font-semibold text-white">
                    Readiness: {draft.qualityAudit.readinessBand.replace(/_/g, ' ')}
                  </div>
                  <p className="text-zinc-300">{draft.qualityAudit.overallAssessment}</p>
                  {draft.qualityAudit.issues?.map((issue, idx) => (
                    <div key={idx} className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                      <span className="font-semibold uppercase text-amber-300">{issue.severity}</span> ·{' '}
                      <span className="text-zinc-200">{issue.area}: {issue.message}</span>
                      <div className="mt-1 text-zinc-400">Suggestion: {issue.suggestion}</div>
                    </div>
                  ))}
                </div>
              )}

              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-2.5 text-xs">
                <div className="font-semibold text-white">
                  AI Search Readiness Checklist ({aiReadiness.passedCount}/{aiReadiness.totalCount})
                </div>
                {aiReadiness.checks.map((c) => (
                  <div key={c.key} className="flex items-start justify-between gap-2 border-b border-zinc-800/60 pb-2 last:border-0">
                    <div>
                      <div className="text-zinc-200">{c.label}</div>
                      <div className="text-zinc-500">{c.note}</div>
                    </div>
                    <span className={c.passed ? 'text-emerald-400 font-semibold' : 'text-zinc-500'}>
                      {c.passed ? 'Pass' : 'Review'}
                    </span>
                  </div>
                ))}
                <p className="pt-2 text-[11px] text-zinc-500">{aiReadiness.disclaimer}</p>
              </div>
            </div>
          )}

          {tab === 'versions' && (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-3">
              <h2 className="text-base font-semibold text-white">Immutable Version History</h2>
              {versions.length === 0 ? (
                <p className="text-xs text-zinc-400">Save the article to create its first immutable snapshot.</p>
              ) : (
                versions.map((v) => (
                  <div key={v.id} className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-xs">
                    <div>
                      <div className="font-medium text-white">
                        v{v.version} — {v.title} ({v.status})
                      </div>
                      <div className="text-zinc-500">
                        {v.changeNote} · {v.savedByEmail} · {v.createdAtIso ? new Date(v.createdAtIso).toLocaleString() : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        updateField('contentMarkdown', v.contentMarkdown);
                        updateField('title', v.title);
                        updateField('excerpt', v.excerpt);
                        setTab('editor');
                        setMessage(`Loaded v${v.version} into editor. Save to create a new version.`);
                      }}
                      className="rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-zinc-700"
                    >
                      Restore
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        <aside className="space-y-5">
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-3 text-xs">
            <h2 className="font-semibold text-white">Publishing Workflow</h2>
            <div>
              <label className="text-zinc-400">Schedule Date &amp; Time</label>
              <input
                type="datetime-local"
                value={draft.scheduledAt ? draft.scheduledAt.slice(0, 16) : ''}
                onChange={(e) => updateField('scheduledAt', e.target.value ? new Date(e.target.value).toISOString() : '')}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-200"
              />
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button type="button" onClick={() => void handleSave('in_review')} className="rounded-lg border border-amber-500/30 bg-amber-500/10 py-1.5 text-amber-200 hover:bg-amber-500/20">
                Submit Review
              </button>
              <button type="button" onClick={() => void handleSave('approved')} className="rounded-lg border border-sky-500/30 bg-sky-500/10 py-1.5 text-sky-200 hover:bg-sky-500/20">
                Approve
              </button>
              <button type="button" onClick={() => void handleSave('scheduled')} className="inline-flex items-center justify-center gap-1 rounded-lg border border-indigo-500/30 bg-indigo-500/10 py-1.5 text-indigo-200 hover:bg-indigo-500/20">
                <CalendarClock className="h-3 w-3" />
                Schedule
              </button>
              <button type="button" onClick={() => void handleSave('unpublished')} className="rounded-lg border border-zinc-700 bg-zinc-800 py-1.5 text-zinc-300 hover:bg-zinc-700">
                Unpublish
              </button>
            </div>
            {draft.id && (
              <a
                href={`/blog/${draft.slug}?previewId=${encodeURIComponent(draft.id)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 py-2 text-zinc-300 hover:border-zinc-700"
              >
                Open Preview Tab
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-3 text-xs">
            <h2 className="font-semibold text-white">Classification</h2>
            <div>
              <label className="text-zinc-400">Topic Cluster</label>
              <select
                value={draft.clusterKey}
                onChange={(e) => updateField('clusterKey', e.target.value as ClusterKey)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-200"
              >
                {Object.values(CONTENT_CLUSTERS).map((c) => (
                  <option key={c.key} value={c.key}>{c.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-zinc-400">Search Intent</label>
              <select
                value={draft.searchIntent}
                onChange={(e) => updateField('searchIntent', e.target.value as SearchIntent)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-200"
              >
                <option value="informational">Informational</option>
                <option value="tutorial">Tutorial</option>
                <option value="comparison">Comparison</option>
                <option value="troubleshooting">Troubleshooting</option>
                <option value="navigational">Navigational</option>
                <option value="commercial">Commercial</option>
              </select>
            </div>
            <div>
              <label className="text-zinc-400">Category</label>
              <select
                value={draft.categorySlug}
                onChange={(e) => {
                  const found = categories.find((c) => c.slug === e.target.value);
                  updateField('categorySlug', e.target.value);
                  updateField('categoryName', found?.name || '');
                }}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-200"
              >
                <option value="">Uncategorized</option>
                {categories.map((c) => (
                  <option key={c.slug} value={c.slug}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-zinc-400">Author</label>
              <select
                value={draft.authorSlug}
                onChange={(e) => {
                  const found = authors.find((a) => a.slug === e.target.value);
                  updateField('authorSlug', e.target.value);
                  updateField('authorName', found?.name || 'VidForge Editorial');
                }}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-200"
              >
                <option value="vidforge-editorial">VidForge Editorial</option>
                {authors.map((a) => (
                  <option key={a.slug} value={a.slug}>{a.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-zinc-400">Secondary Keywords (comma-separated)</label>
              <input
                type="text"
                value={secondaryText}
                onChange={(e) => {
                  setSecondaryText(e.target.value);
                  setDirty(true);
                }}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-200"
              />
            </div>
            <div>
              <label className="text-zinc-400">Related Article Slugs</label>
              <input
                type="text"
                value={relatedText}
                onChange={(e) => {
                  setRelatedText(e.target.value);
                  setDirty(true);
                }}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-200"
              />
            </div>
            {tags.length > 0 && (
              <div>
                <label className="text-zinc-400">Tags</label>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {tags.map((t) => {
                    const active = draft.tagSlugs.includes(t.slug);
                    return (
                      <button
                        key={t.slug}
                        type="button"
                        onClick={() =>
                          updateField(
                            'tagSlugs',
                            active ? draft.tagSlugs.filter((x) => x !== t.slug) : [...draft.tagSlugs, t.slug]
                          )
                        }
                        className={`rounded px-2 py-0.5 text-[11px] border ${
                          active
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-400'
                        }`}
                      >
                        #{t.slug}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-2 text-xs">
            <h2 className="font-semibold text-white">Contextual Tool CTAs</h2>
            {TOOLS_REGISTRY.map((tool) => (
              <label key={tool.id} className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.recommendedToolIds.includes(tool.id)}
                  onChange={() => toggleTool(tool.id)}
                />
                <span>{tool.name}</span>
              </label>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
};
