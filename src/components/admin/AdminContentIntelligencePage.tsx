import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Lightbulb, Plus, Sparkles, Trash2, X } from 'lucide-react';
import {
  CONTENT_CLUSTERS,
  ClusterKey,
  ContentOpportunityRecord,
  TopicRegistryEntry,
  TopicRegistryStatus,
} from '../../data/cmsTypes.ts';
import {
  deleteTopicRegistryEntry,
  listAllArticlesAdmin,
  listContentOpportunities,
  listTopicRegistry,
  logAdminActivity,
  runDuplicateCheckAgainstDatabase,
  saveContentOpportunity,
  upsertTopicRegistryEntry,
} from '../../services/cmsService.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { calculateTransparentOpportunityScore } from '../../utils/seoValidation.ts';
import { DiscoveredTopicSuggestion, callGrowthAi } from './adminApi.ts';
import { StatusPill } from './AdminDashboardPage.tsx';

export const AdminContentIntelligencePage: React.FC = () => {
  const { getIdToken } = useAuth();
  const navigate = useNavigate();

  const [tab, setTab] = useState<'opportunities' | 'registry'>('opportunities');
  const [opportunities, setOpportunities] = useState<ContentOpportunityRecord[]>([]);
  const [registry, setRegistry] = useState<TopicRegistryEntry[]>([]);
  const [existingTitles, setExistingTitles] = useState<string[]>([]);
  const [clusterFilter, setClusterFilter] = useState<'all' | ClusterKey>('all');
  const [registryStatusFilter, setRegistryStatusFilter] = useState<'all' | TopicRegistryStatus>('all');
  const [focusSeed, setFocusSeed] = useState('');
  const [discovering, setDiscovering] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Manual registry entry form
  const [newTopic, setNewTopic] = useState('');
  const [newKeyword, setNewKeyword] = useState('');
  const [newStatus, setNewStatus] = useState<TopicRegistryStatus>('planned');
  const [newRejection, setNewRejection] = useState('');

  const load = async () => {
    try {
      const [opps, reg, arts] = await Promise.all([
        listContentOpportunities(150),
        listTopicRegistry(250),
        listAllArticlesAdmin(200),
      ]);
      setOpportunities(opps);
      setRegistry(reg);
      setExistingTitles([
        ...arts.map((a) => `${a.title} [article:${a.status}]`),
        ...reg.map((r) => `${r.topic} [registry:${r.status}]`),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load content intelligence.');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleDiscoverTopics = async () => {
    const token = await getIdToken();
    if (!token) {
      setError('Admin session token unavailable.');
      return;
    }
    setDiscovering(true);
    setError('');
    setMessage('');
    try {
      const res = await callGrowthAi<{ opportunities: DiscoveredTopicSuggestion[] }>(token, {
        action: 'discover_topics',
        seedFocus: focusSeed.trim() || undefined,
        clusterKey: clusterFilter === 'all' ? undefined : clusterFilter,
        existingTopics: existingTitles.slice(0, 80),
      });
      const suggestions = res.opportunities || [];
      let savedCount = 0;
      let flaggedCount = 0;

      for (const s of suggestions) {
        const dup = await runDuplicateCheckAgainstDatabase({
          title: s.suggestedTitle || s.topic,
          primaryKeyword: s.primaryKeyword,
          secondaryKeywords: s.secondaryKeywords,
          searchIntent: s.searchIntent,
          clusterKey: s.clusterKey,
        });
        const breakdown = calculateTransparentOpportunityScore({
          hasMeasuredDemand: false,
          vidforgeRelevance: s.vidforgeRelevance || 4,
          intentClarity: s.intentClarity || 4,
          rankingOpportunity: s.rankingOpportunity || 3,
          competitionFeasibility: s.competitionFeasibility || 3,
          toolConversionPotential: s.toolConversionPotential || 4,
          isSeasonal: Boolean(s.isSeasonal),
        });
        if (dup.decision !== 'allow') flaggedCount++;
        const saved = await saveContentOpportunity({
          topic: s.topic,
          suggestedTitle: s.suggestedTitle || s.topic,
          primaryKeyword: s.primaryKeyword || '',
          secondaryKeywords: s.secondaryKeywords || [],
          relatedQuestions: s.relatedQuestions || [],
          searchIntent: s.searchIntent || 'informational',
          targetAudience: s.targetAudience || 'YouTube creators',
          whyItMatters: s.whyItMatters || '',
          relevantToolId: s.relevantToolId || 'transcript-generator',
          articleType: s.articleType || 'guide',
          clusterKey: (s.clusterKey || 'general') as ClusterKey,
          competingContent: s.competingContent || '',
          contentGaps: s.contentGaps || '',
          demandEvidence: s.demandEvidence || 'AI-estimated — no measured Search Console volume attached.',
          dataSource: 'gemini_ai_estimated',
          isMeasuredData: false,
          locale: 'en-US',
          priorityScore: breakdown.total,
          scoreBreakdown: breakdown,
          confidenceLevel: s.confidenceLevel || 'medium',
          recommendedAction: dup.decision !== 'allow' ? dup.recommendedAction : s.recommendedAction || 'create_new',
          status: dup.decision === 'block_duplicate' ? 'rejected' : 'new',
          duplicateCheck: dup,
          discoveredAt: new Date().toISOString(),
        });
        await upsertTopicRegistryEntry({
          topic: saved.suggestedTitle,
          primaryKeyword: saved.primaryKeyword,
          secondaryKeywords: saved.secondaryKeywords,
          searchIntent: saved.searchIntent,
          clusterKey: saved.clusterKey,
          status: dup.decision === 'block_duplicate' ? 'rejected' : 'discovered',
          linkedOpportunityId: saved.id,
          rejectionReason:
            dup.decision === 'block_duplicate'
              ? `Auto-flagged duplicate risk (${dup.overallRiskScore}/100) during discovery.`
              : undefined,
        });
        savedCount++;
      }

      await logAdminActivity(
        'topics_discovered',
        `Discovered ${savedCount} topic suggestions (${flaggedCount} flagged for overlap with existing content).`,
        'contentOpportunities'
      );
      setMessage(
        `Saved ${savedCount} AI-estimated opportunities (${flaggedCount} automatically flagged as overlapping existing articles/topics).`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Topic discovery failed.');
    } finally {
      setDiscovering(false);
    }
  };

  const handleRejectOpportunity = async (opp: ContentOpportunityRecord) => {
    const reason = window.prompt('Optional reason for rejecting this topic (saved to Topic Registry):', 'Too similar or low priority') ?? null;
    if (reason === null) return;
    await saveContentOpportunity({ ...opp, status: 'rejected' });
    await upsertTopicRegistryEntry({
      topic: opp.suggestedTitle || opp.topic,
      primaryKeyword: opp.primaryKeyword,
      secondaryKeywords: opp.secondaryKeywords,
      searchIntent: opp.searchIntent,
      clusterKey: opp.clusterKey,
      status: 'rejected',
      linkedOpportunityId: opp.id,
      rejectionReason: reason || 'Rejected by admin',
    });
    setMessage(`Rejected "${opp.suggestedTitle}" and recorded in Topic Registry.`);
    await load();
  };

  const handleSendToAutopilot = (opp: ContentOpportunityRecord) => {
    const params = new URLSearchParams({
      topic: opp.suggestedTitle || opp.topic,
      keyword: opp.primaryKeyword || '',
      cluster: opp.clusterKey || 'general',
      intent: opp.searchIntent || 'informational',
      opportunityId: opp.id,
    });
    navigate(`/admin/content-autopilot?${params.toString()}`);
  };

  const handleAddRegistryEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTopic.trim()) return;
    await upsertTopicRegistryEntry({
      topic: newTopic.trim(),
      primaryKeyword: newKeyword.trim(),
      status: newStatus,
      rejectionReason: newStatus === 'rejected' ? newRejection.trim() : undefined,
    });
    setNewTopic('');
    setNewKeyword('');
    setNewRejection('');
    setMessage('Added entry to persistent Content-Topic Registry.');
    await load();
  };

  const filteredOpps = opportunities.filter(
    (o) => clusterFilter === 'all' || o.clusterKey === clusterFilter
  );
  const filteredReg = registry.filter(
    (r) => registryStatusFilter === 'all' || r.status === registryStatusFilter
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Content Intelligence &amp; Topic Registry</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Discover genuinely new opportunities with transparent scoring (AI-estimated unless backed by GSC) and track every topic across its lifecycle.
          </p>
        </div>
      </div>

      {message && <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">{message}</div>}
      {error && <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">{error}</div>}

      <div className="flex gap-2 border-b border-zinc-800">
        <button
          type="button"
          onClick={() => setTab('opportunities')}
          className={`border-b-2 px-4 py-2.5 text-xs font-medium ${
            tab === 'opportunities' ? 'border-emerald-400 text-emerald-300' : 'border-transparent text-zinc-400'
          }`}
        >
          Topic Opportunities ({opportunities.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('registry')}
          className={`border-b-2 px-4 py-2.5 text-xs font-medium ${
            tab === 'registry' ? 'border-emerald-400 text-emerald-300' : 'border-transparent text-zinc-400'
          }`}
        >
          Persistent Topic Registry ({registry.length})
        </button>
      </div>

      {tab === 'opportunities' && (
        <div className="space-y-6">
          <div className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="text-xs text-zinc-400">Optional Seed Focus</label>
              <input
                type="text"
                value={focusSeed}
                onChange={(e) => setFocusSeed(e.target.value)}
                placeholder="e.g., SRT subtitles for Shorts, thumbnail dimensions..."
                className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="text-xs text-zinc-400">Cluster</label>
              <select
                value={clusterFilter}
                onChange={(e) => setClusterFilter(e.target.value as 'all' | ClusterKey)}
                className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
              >
                <option value="all">All clusters</option>
                {Object.values(CONTENT_CLUSTERS).map((c) => (
                  <option key={c.key} value={c.key}>{c.label}</option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={discovering}
              onClick={() => void handleDiscoverTopics()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              {discovering ? 'Discovering...' : 'Discover Topics (Gemini)'}
            </button>
          </div>

          {filteredOpps.length === 0 ? (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-10 text-center text-sm text-zinc-400">
              <Lightbulb className="mx-auto mb-3 h-7 w-7 text-zinc-500" />
              No topic opportunities saved yet. Click &ldquo;Discover Topics (Gemini)&rdquo; to generate duplicate-checked suggestions.
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {filteredOpps.map((opp) => (
                <div key={opp.id} className="flex flex-col rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-300">
                          Cluster {opp.clusterKey}
                        </span>
                        <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                          {opp.isMeasuredData ? 'GSC Measured' : 'AI-Estimated'}
                        </span>
                        <StatusPill status={opp.status} />
                      </div>
                      <h2 className="mt-2 text-base font-semibold text-white">{opp.suggestedTitle}</h2>
                      <p className="text-xs text-zinc-400">Primary keyword: {opp.primaryKeyword}</p>
                    </div>
                    <div className="shrink-0 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-center">
                      <div className="text-lg font-bold text-emerald-400">{opp.priorityScore}</div>
                      <div className="text-[10px] text-zinc-500">Score</div>
                    </div>
                  </div>

                  <p className="text-xs text-zinc-300 leading-relaxed">{opp.whyItMatters}</p>
                  <div className="text-[11px] text-zinc-500">
                    Evidence: {opp.demandEvidence} · Tool: {opp.relevantToolId} · Intent: {opp.searchIntent}
                  </div>

                  {opp.duplicateCheck && opp.duplicateCheck.decision !== 'allow' && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                      Overlap warning ({opp.duplicateCheck.overallRiskScore}/100): Recommended action is{' '}
                      <strong>{opp.duplicateCheck.recommendedAction.replace(/_/g, ' ')}</strong>.
                    </div>
                  )}

                  <div className="mt-auto flex flex-wrap gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => handleSendToAutopilot(opp)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Open in Autopilot
                    </button>
                    {opp.status !== 'rejected' && (
                      <button
                        type="button"
                        onClick={() => void handleRejectOpportunity(opp)}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs text-zinc-300 hover:text-red-300"
                      >
                        <X className="h-3.5 w-3.5" />
                        Reject &amp; Log
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'registry' && (
        <div className="space-y-5">
          <form onSubmit={handleAddRegistryEntry} className="grid gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 sm:grid-cols-4">
            <input
              type="text"
              required
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              placeholder="Topic title to track..."
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white sm:col-span-2"
            />
            <input
              type="text"
              value={newKeyword}
              onChange={(e) => setNewKeyword(e.target.value)}
              placeholder="Primary keyword"
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
            />
            <select
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as TopicRegistryStatus)}
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
            >
              <option value="planned">Planned</option>
              <option value="rejected">Rejected</option>
              <option value="discovered">Discovered</option>
              <option value="drafted">Drafted</option>
              <option value="published">Published</option>
            </select>
            {newStatus === 'rejected' && (
              <input
                type="text"
                value={newRejection}
                onChange={(e) => setNewRejection(e.target.value)}
                placeholder="Reason rejected (optional)"
                className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white sm:col-span-3"
              />
            )}
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              <Plus className="h-3.5 w-3.5" />
              Track Topic
            </button>
          </form>

          <div className="flex justify-end">
            <select
              value={registryStatusFilter}
              onChange={(e) => setRegistryStatusFilter(e.target.value as 'all' | TopicRegistryStatus)}
              className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200"
            >
              <option value="all">All statuses</option>
              <option value="discovered">Discovered</option>
              <option value="planned">Planned</option>
              <option value="rejected">Rejected</option>
              <option value="drafted">Drafted</option>
              <option value="reviewing">Reviewing</option>
              <option value="scheduled">Scheduled</option>
              <option value="published">Published</option>
            </select>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/50">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-3">Topic</th>
                  <th className="px-4 py-3">Keyword</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Note / Rejection</th>
                  <th className="px-4 py-3 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {filteredReg.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-medium text-white">{r.topic}</td>
                    <td className="px-4 py-3 text-zinc-400">{r.primaryKeyword || '—'}</td>
                    <td className="px-4 py-3"><StatusPill status={r.status} /></td>
                    <td className="px-4 py-3 text-zinc-500">{r.rejectionReason || (r.linkedArticleSlug ? `/blog/${r.linkedArticleSlug}` : '—')}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void deleteTopicRegistryEntry(r.id).then(load)}
                        className="rounded p-1 text-zinc-500 hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
                {filteredReg.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-zinc-400">
                      No topics registered yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
