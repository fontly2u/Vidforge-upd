import React from 'react';
import { Link } from 'react-router-dom';
import { AlertOctagon, AlertTriangle, CheckCircle2, ExternalLink } from 'lucide-react';
import { DuplicateCheckReport } from '../../data/cmsTypes.ts';

interface DuplicateReportPanelProps {
  report: DuplicateCheckReport | null;
  overrideAcknowledged?: boolean;
  overrideReason?: string;
  onOverrideAcknowledgedChange?: (val: boolean) => void;
  onOverrideReasonChange?: (val: string) => void;
  showOverrideControls?: boolean;
}

export const DuplicateReportPanel: React.FC<DuplicateReportPanelProps> = ({
  report,
  overrideAcknowledged = false,
  overrideReason = '',
  onOverrideAcknowledgedChange,
  onOverrideReasonChange,
  showOverrideControls = false,
}) => {
  if (!report) return null;

  const isBlock = report.decision === 'block_duplicate';
  const isWarn = report.decision === 'warn_update_existing';

  return (
    <div
      className={`rounded-2xl border p-4 text-xs ${
        isBlock
          ? 'border-red-500/40 bg-red-500/10 text-red-100'
          : isWarn
            ? 'border-amber-500/40 bg-amber-500/10 text-amber-100'
            : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          {isBlock ? (
            <AlertOctagon className="h-4 w-4 shrink-0 text-red-300 mt-0.5" />
          ) : isWarn ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300 mt-0.5" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300 mt-0.5" />
          )}
          <div>
            <div className="font-semibold">
              {isBlock
                ? 'High Duplicate / Cannibalization Risk — Creation/Publish Blocked'
                : isWarn
                  ? 'Similar Existing Content Found — Consider Updating Existing Article'
                  : 'Duplicate-Content Check Passed'}
            </div>
            <p className="mt-0.5 opacity-90">
              Risk score: <strong>{report.overallRiskScore}/100</strong> · Recommended action:{' '}
              <strong>{report.recommendedAction.replace(/_/g, ' ')}</strong> · Inspected{' '}
              {report.inspectedArticleCount} article(s) and {report.inspectedTopicCount} registry entry/entries.
            </p>
          </div>
        </div>
        <span className="rounded bg-black/25 px-2 py-0.5 text-[10px] opacity-80">
          {new Date(report.checkedAt).toLocaleTimeString()}
        </span>
      </div>

      {report.matches.length > 0 && (
        <div className="mt-3 space-y-2">
          {report.matches.slice(0, 5).map((m) => (
            <div
              key={`${m.sourceType}-${m.id}`}
              className="rounded-xl border border-white/10 bg-black/25 p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-medium text-white">
                  {m.title}{' '}
                  <span className="ml-1.5 rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase">
                    {m.sourceType === 'article' ? m.status : `registry:${m.status}`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold">
                    Score {m.combinedScore}/100 · {m.cannibalizationRisk} risk
                  </span>
                  {m.sourceType === 'article' && (
                    <Link
                      to={`/admin/articles/${m.id}`}
                      className="inline-flex items-center gap-1 rounded bg-white/10 px-2 py-0.5 text-[10px] hover:bg-white/20"
                    >
                      Open existing
                      <ExternalLink className="h-2.5 w-2.5" />
                    </Link>
                  )}
                </div>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] opacity-80">
                <span>Title: {Math.round(m.titleSimilarity * 100)}%</span>
                <span>Semantic/Content: {Math.round(m.contentSimilarity * 100)}%</span>
                <span>Keyword overlap: {Math.round(m.keywordOverlap * 100)}%</span>
                <span>Intent match: {m.intentMatch ? 'Yes' : 'No'}</span>
              </div>
              {m.reasons.length > 0 && (
                <ul className="mt-1 list-disc pl-4 text-[11px] opacity-90">
                  {m.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}

      {showOverrideControls && (isBlock || isWarn) && (
        <div className="mt-3 rounded-xl border border-white/15 bg-black/30 p-3 space-y-2.5">
          <div className="font-semibold text-white">
            Explicit Admin Review Override (Logged to Activity Audit)
          </div>
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={overrideAcknowledged}
              onChange={(e) => onOverrideAcknowledgedChange?.(e.target.checked)}
              className="mt-0.5 rounded border-zinc-600 bg-zinc-900 text-emerald-500"
            />
            <span>
              I have reviewed the matching article(s)/topic(s) above and confirm this content serves a distinct search intent or intentionally supersedes the existing record.
            </span>
          </label>
          <input
            type="text"
            value={overrideReason}
            onChange={(e) => onOverrideReasonChange?.(e.target.value)}
            placeholder="Required reason for override (e.g., distinct troubleshooting intent, updating seasonal coverage)..."
            className="w-full rounded-lg border border-white/15 bg-zinc-950/90 px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-emerald-500/60 focus:outline-none"
          />
        </div>
      )}
    </div>
  );
};
