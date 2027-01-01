import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, FileText, ShieldAlert, Sparkles } from 'lucide-react';
import {
  CONTENT_CLUSTERS,
  ClusterKey,
  DuplicateCheckReport,
  SearchIntent,
} from '../../data/cmsTypes.ts';
import { ToolId } from '../../types/index.ts';
import {
  logAdminActivity,
  runDuplicateCheckAgainstDatabase,
  saveArticleAdmin,
  saveContentResearch,
} from '../../services/cmsService.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { slugify } from '../../utils/sanitizeHtml.ts';
import {
  AuditResponse,
  GeneratedArticlePayload,
  GeneratedOutlinePayload,
  TopicResearchPayload,
  callGrowthAi,
} from './adminApi.ts';
import { DuplicateReportPanel } from './DuplicateReportPanel.tsx';

export const AdminContentAutopilotPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, getIdToken } = useAuth();

  const [topic, setTopic] = useState(searchParams.get('topic') || '');
  const [primaryKeyword, setPrimaryKeyword] = useState(searchParams.get('keyword') || '');
  const [clusterKey, setClusterKey] = useState<ClusterKey>(
    (searchParams.get('cluster') as ClusterKey) || 'general'
  );
  const [searchIntent, setSearchIntent] = useState<SearchIntent>(
    (searchParams.get('intent') as SearchIntent) || 'informational'
  );

  const [dupReport, setDupReport] = useState<DuplicateCheckReport | null>(null);
  const [overrideAck, setOverrideAck] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [research, setResearch] = useState<TopicResearchPayload | null>(null);
  const [outline, setOutline] = useState<GeneratedOutlinePayload | null>(null);
  const [draft, setDraft] = useState<GeneratedArticlePayload | null>(null);
  const [busyStep, setBusyStep] = useState<string>('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const canProceedPastDup = () => {
    if (!dupReport) return false;
    if (dupReport.decision === 'allow') return true;
    return overrideAck && overrideReason.trim().length >= 8;
  };

  const handleDuplicateCheck = async () => {
    if (!topic.trim()) {
      setError('Enter a topic before checking for duplicates.');
      return;
    }
    setBusyStep('dup');
    setError('');
    try {
      const report = await runDuplicateCheckAgainstDatabase({
        title: topic,
        primaryKeyword,
        searchIntent,
        clusterKey,
      });
      setDupReport(report);
      setMessage(
        report.decision === 'allow'
          ? 'No significant overlap found. Safe to proceed to Research.'
          : 'Similar content detected — review the recommendations below before continuing.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Duplicate check failed.');
    } finally {
      setBusyStep('');
    }
  };

  const handleResearch = async () => {
    if (!canProceedPastDup()) {
      setError('Run Duplicate Check first (or acknowledge overlap with an explicit reason) before researching.');
      return;
    }
    const token = await getIdToken();
    if (!token) return;
    setBusyStep('research');
    setError('');
    try {
      if (dupReport && dupReport.decision !== 'allow') {
        await logAdminActivity(
          'duplicate_override_autopilot',
          `Autopilot override for "${topic}": ${overrideReason.trim()}`,
          'autopilot'
        );
      }
      const res = await callGrowthAi<{ research: TopicResearchPayload }>(token, {
        action: 'research_topic',
        topic,
        primaryKeyword,
        searchIntent,
      });
      setResearch(res.research);
      await saveContentResearch({
        topic,
        primaryKeyword,
        searchIntentSummary: res.research.searchIntentSummary || '',
        researchStatus: res.research.researchStatus,
        verifiedFacts: res.research.verifiedFacts || [],
        assumptionsToVerify: res.research.assumptionsToVerify || [],
        conflictingInfo: res.research.conflictingInfo || [],
        missingInfo: res.research.missingInfo || [],
        outdatedNotes: res.research.outdatedNotes || [],
        sources: res.research.sources || [],
      });
      setMessage(`Research brief saved (status: ${res.research.researchStatus}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Research step failed.');
    } finally {
      setBusyStep('');
    }
  };

  const handleOutline = async () => {
    const token = await getIdToken();
    if (!token || !research) return;
    setBusyStep('outline');
    setError('');
    try {
      const res = await callGrowthAi<{ outline: GeneratedOutlinePayload }>(token, {
        action: 'generate_outline',
        topic,
        primaryKeyword,
        searchIntent,
        clusterKey,
        research,
      });
      setOutline(res.outline);
      setMessage('Outline generated. Review sections before drafting the full article.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Outline step failed.');
    } finally {
      setBusyStep('');
    }
  };

  const handleGenerateDraft = async () => {
    const token = await getIdToken();
    if (!token || !outline) return;
    setBusyStep('draft');
    setError('');
    try {
      const res = await callGrowthAi<{ article: GeneratedArticlePayload }>(token, {
        action: 'generate_article',
        topic,
        primaryKeyword,
        outline,
        research,
      });
      setDraft(res.article);
      setMessage('Draft generated. Always verify facts and edit in CMS before human approval.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Draft generation failed.');
    } finally {
      setBusyStep('');
    }
  };

  const handleSaveToCms = async () => {
    if (!draft) return;
    setBusyStep('save');
    setError('');
    try {
      // Re-run duplicate detection against full generated body!
      const finalDup = await runDuplicateCheckAgainstDatabase({
        title: draft.title || topic,
        primaryKeyword: draft.primaryKeyword || primaryKeyword,
        secondaryKeywords: draft.secondaryKeywords,
        searchIntent,
        clusterKey,
        contentMarkdown: draft.contentMarkdown,
      });

      const token = await getIdToken();
      let auditData = undefined;
      if (token) {
        const auditRes = await callGrowthAi<AuditResponse>(token, {
          action: 'audit_article',
          title: draft.title,
          primaryKeyword: draft.primaryKeyword,
          contentMarkdown: draft.contentMarkdown,
          sources: research?.sources || [],
        }).catch(() => null);
        auditData = auditRes?.audit;
      }

      const saved = await saveArticleAdmin(
        {
          title: draft.title || topic,
          slug: slugify(draft.slug || draft.title || topic),
          excerpt: draft.excerpt || '',
          contentMarkdown: draft.contentMarkdown || '',
          status: 'draft', // NEVER auto-publish from Autopilot
          primaryKeyword: draft.primaryKeyword || primaryKeyword,
          secondaryKeywords: draft.secondaryKeywords || [],
          searchIntent,
          clusterKey,
          seoTitle: draft.seoTitle || draft.title,
          metaDescription: draft.metaDescription || draft.excerpt,
          featuredImageAlt: draft.featuredImageAlt || '',
          faqs: draft.faqs || [],
          sources: research?.sources || [],
          recommendedToolIds: (draft.suggestedRelatedToolIds || []) as ToolId[],
          aiGenerated: true,
          qualityAudit: auditData,
          duplicateCheck: finalDup,
          duplicateOverride:
            dupReport && dupReport.decision !== 'allow'
              ? {
                  acknowledged: overrideAck,
                  reason: overrideReason.trim(),
                  overriddenByEmail: user?.email || '',
                  overriddenAt: new Date().toISOString(),
                  matchedIds: dupReport.matches.map((m) => m.id),
                }
              : null,
        },
        { changeNote: 'Created as draft from Content Autopilot (human approval required)' }
      );
      navigate(`/admin/articles/${saved.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save draft to CMS.');
    } finally {
      setBusyStep('');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Content Autopilot</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Guided research-to-draft pipeline with a mandatory duplicate-content gate before generation. Autopilot saves drafts only and never auto-publishes.
        </p>
      </div>

      {message && <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">{message}</div>}
      {error && <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">{error}</div>}

      {/* Step 1: Topic + Duplicate Check */}
      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <ShieldAlert className="h-4 w-4 text-emerald-400" />
          Step 1 — Topic &amp; Mandatory Duplicate-Content Gate
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <input
            type="text"
            value={topic}
            onChange={(e) => {
              setTopic(e.target.value);
              setDupReport(null);
            }}
            placeholder="Proposed article title or topic..."
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white sm:col-span-2"
          />
          <input
            type="text"
            value={primaryKeyword}
            onChange={(e) => setPrimaryKeyword(e.target.value)}
            placeholder="Target primary keyword"
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-xs text-white"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={clusterKey}
              onChange={(e) => setClusterKey(e.target.value as ClusterKey)}
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
            >
              {Object.values(CONTENT_CLUSTERS).map((c) => (
                <option key={c.key} value={c.key}>{c.key === 'general' ? 'General' : `Cluster ${c.key}`}</option>
              ))}
            </select>
            <select
              value={searchIntent}
              onChange={(e) => setSearchIntent(e.target.value as SearchIntent)}
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
            >
              <option value="informational">Informational</option>
              <option value="tutorial">Tutorial</option>
              <option value="comparison">Comparison</option>
              <option value="troubleshooting">Troubleshooting</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          disabled={busyStep === 'dup'}
          onClick={() => void handleDuplicateCheck()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          {busyStep === 'dup' ? 'Scanning all articles & registry...' : 'Run Duplicate-Content Check'}
        </button>

        <DuplicateReportPanel
          report={dupReport}
          showOverrideControls
          overrideAcknowledged={overrideAck}
          overrideReason={overrideReason}
          onOverrideAcknowledgedChange={setOverrideAck}
          onOverrideReasonChange={setOverrideReason}
        />
      </section>

      {/* Step 2: Research */}
      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 space-y-3">
        <div className="flex items-center justify-between">
          <div className="text-sm font-semibold text-white">Step 2 — Source-Grounded Research</div>
          <button
            type="button"
            disabled={!canProceedPastDup() || busyStep === 'research'}
            onClick={() => void handleResearch()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-medium text-emerald-300 disabled:opacity-40"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {busyStep === 'research' ? 'Researching...' : 'Run Research'}
          </button>
        </div>
        {research && (
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-xs space-y-2 text-zinc-300">
            <div>
              <strong>Status:</strong>{' '}
              <span className={research.researchStatus === 'grounded' ? 'text-emerald-400' : 'text-amber-300'}>
                {research.researchStatus}
              </span>
            </div>
            <p>{research.searchIntentSummary}</p>
            <div className="text-zinc-500">{research.sources.length} source(s) captured.</div>
          </div>
        )}
      </section>

      {/* Step 3: Outline */}
      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 space-y-3">
        <div className="flex items-center justify-between">
          <div className="text-sm font-semibold text-white">Step 3 — Structured Outline</div>
          <button
            type="button"
            disabled={!research || busyStep === 'outline'}
            onClick={() => void handleOutline()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-medium text-emerald-300 disabled:opacity-40"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {busyStep === 'outline' ? 'Outlining...' : 'Generate Outline'}
          </button>
        </div>
        {outline && (
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-xs space-y-2 text-zinc-300">
            <div className="font-semibold text-white">{outline.recommendedTitle}</div>
            <ul className="list-disc pl-4 space-y-1">
              {outline.sections.map((s, i) => (
                <li key={i}>{s.heading}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Step 4: Draft & Transfer */}
      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="text-sm font-semibold text-white">Step 4 — Generate Draft &amp; Send to CMS</div>
          <button
            type="button"
            disabled={!outline || busyStep === 'draft'}
            onClick={() => void handleGenerateDraft()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-medium text-emerald-300 disabled:opacity-40"
          >
            <FileText className="h-3.5 w-3.5" />
            {busyStep === 'draft' ? 'Drafting...' : 'Generate Full Draft'}
          </button>
        </div>
        {draft && (
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 space-y-3 text-xs">
            <div className="flex items-center gap-2 text-emerald-300 font-medium">
              <CheckCircle2 className="h-4 w-4" />
              Draft ready: {draft.title}
            </div>
            <p className="text-zinc-400">{draft.excerpt}</p>
            <button
              type="button"
              disabled={busyStep === 'save'}
              onClick={() => void handleSaveToCms()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {busyStep === 'save' ? 'Auditing & Saving...' : 'Re-Check Duplicates, Save Draft & Open Editor'}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
