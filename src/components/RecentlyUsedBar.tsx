import React from 'react';
import { Link } from 'react-router-dom';
import { ToolId } from '../types/index.ts';
import { TOOLS_REGISTRY } from '../data/tools.ts';

interface RecentlyUsedBarProps {
  favorites: ToolId[];
  recentTools: { id: ToolId; timestamp: string }[];
  onClearHistory: () => void;
  onToggleFavorite: (id: ToolId) => void;
}

export const RecentlyUsedBar: React.FC<RecentlyUsedBarProps> = ({
  favorites,
  recentTools,
  onClearHistory,
  onToggleFavorite,
}) => {
  // Only show if user has favorites or recent history
  if (favorites.length === 0 && recentTools.length === 0) {
    return null;
  }

  const favoriteTools = TOOLS_REGISTRY.filter((t) => favorites.includes(t.id));
  const recentToolObjs = recentTools
    .map((r) => ({
      tool: TOOLS_REGISTRY.find((t) => t.id === r.id),
      timestamp: r.timestamp,
    }))
    .filter((r): r is { tool: (typeof TOOLS_REGISTRY)[0]; timestamp: string } => !!r.tool);

  return (
    <section className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 sm:p-6 flex flex-col gap-5 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-1 border-b border-[#292E39]/60">
        <div className="flex items-center gap-2.5">
          <span className="material-symbols-outlined text-[20px] text-[#568DFF]">
            history
          </span>
          <h2 className="text-base sm:text-lg font-bold text-white font-headline">
            Pick up where you left off
          </h2>
        </div>
        <span className="text-xs text-[#A1A7B3]">
          Saved locally in your browser · No account needed
        </span>
      </div>

      {/* Favourites Section */}
      {favoriteTools.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="text-xs font-semibold text-[#FFB547] flex items-center gap-1.5 uppercase tracking-wider">
            <span className="material-symbols-outlined text-[16px]">star</span>
            <span>Pinned Favourites ({favoriteTools.length})</span>
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {favoriteTools.map((t) => (
              <div
                key={t.id}
                className="bg-[#1C202A] border border-[#292E39] hover:border-[#2878FF] rounded-lg p-3.5 flex items-center justify-between gap-3 transition-all group"
              >
                <Link
                  to={t.path}
                  className="flex items-center gap-3 min-w-0 flex-1"
                >
                  <div className={`w-9 h-9 rounded-md flex items-center justify-center shrink-0 ${
                    t.category === 'Extractors' ? 'bg-[#410004] text-[#FF4545]' : 'bg-[#001945] text-[#568DFF]'
                  }`}>
                    <span className="material-symbols-outlined text-[18px]">
                      {t.icon}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white group-hover:text-[#568DFF] transition-colors truncate">
                      {t.shortName}
                    </p>
                    <p className="text-[11px] text-[#A1A7B3]">
                      Pinned to Quickbar
                    </p>
                  </div>
                </Link>
                <button
                  type="button"
                  onClick={() => onToggleFavorite(t.id)}
                  title="Unpin from favorites"
                  className="text-[#FFB547] hover:scale-110 p-1 cursor-pointer transition-transform"
                >
                  <span className="material-symbols-outlined text-[18px]">star</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recently Used Row */}
      {recentToolObjs.length > 0 && (
        <div className="flex flex-col gap-3 pt-2 border-t border-[#292E39]/60">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[#A1A7B3] uppercase tracking-wider">
              Recently Used
            </h3>
            <button
              type="button"
              onClick={onClearHistory}
              className="text-xs text-[#A1A7B3] hover:text-white transition-colors cursor-pointer"
            >
              Clear history
            </button>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {recentToolObjs.map(({ tool, timestamp }, idx) => (
              <Link
                key={idx}
                to={tool.path}
                className="px-3.5 py-1.5 rounded-full bg-[#1C202A] border border-[#292E39] hover:border-[#3A4150] text-xs font-medium text-white inline-flex items-center gap-2 hover:bg-[#222734] transition-colors"
              >
                <span className="material-symbols-outlined text-[16px] text-[#2878FF]">
                  {tool.icon}
                </span>
                <span>{tool.shortName}</span>
                <span className="text-[10px] text-[#A1A7B3] font-mono border-l border-[#292E39] pl-1.5">
                  {timestamp}
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
