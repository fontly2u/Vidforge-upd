import React from 'react';
import { Link } from 'react-router-dom';
import { TOOLS_REGISTRY } from '../data/tools.ts';

interface QuickStudioPanelProps {
  onOpenSearch: () => void;
}

export const QuickStudioPanel: React.FC<QuickStudioPanelProps> = ({
  onOpenSearch,
}) => {
  return (
    <section className="border-b border-[#292E39] pt-8 pb-12">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left Column (7 cols): Hero Value Proposition */}
          <div className="lg:col-span-7 flex flex-col gap-5">
            <div className="inline-flex items-center gap-2.5 bg-[#1C202A] border border-[#292E39] px-3.5 py-1 rounded-full w-fit">
              <span className="w-2 h-2 rounded-full bg-[#25C685] animate-pulse" aria-hidden="true" />
              <span className="text-xs font-semibold text-white tracking-wide">
                100% Free Core Tools · No Account Required
              </span>
            </div>

            <h1 className="text-3xl sm:text-4xl lg:text-[44px] font-extrabold text-white tracking-tight leading-[1.15] font-display">
              Free YouTube Creator Tools Built for Speed &amp; Clarity.
            </h1>

            <p className="text-base sm:text-lg text-[#A1A7B3] max-w-2xl leading-relaxed">
              Generate word-for-word transcripts, verify real HD thumbnails, inspect video tags, summarize long transcripts, and draft stronger titles—without sign-ups or clutter.
            </p>

            {/* Quick Search & Exploration Buttons */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
              <div 
                onClick={onOpenSearch}
                className="relative flex-1 max-w-md flex items-center cursor-pointer group"
              >
                <span className="material-symbols-outlined text-[20px] text-[#A1A7B3] group-hover:text-[#2878FF] absolute left-3.5 pointer-events-none transition-colors">
                  search
                </span>
                <div className="w-full min-h-[44px] pl-10 pr-10 py-2.5 rounded-lg bg-[#171A22] border border-[#292E39] group-hover:border-[#2878FF]/60 flex items-center text-[#A1A7B3] text-sm font-body transition-colors">
                  <span>Search for a creator tool...</span>
                </div>
                <kbd className="absolute right-3 px-1.5 py-0.5 text-[11px] font-mono text-[#A1A7B3] bg-[#0B0D12] border border-[#292E39] rounded pointer-events-none">
                  /
                </kbd>
              </div>

              <a
                href="#popular-tools"
                onClick={(e) => {
                  e.preventDefault();
                  const el = document.getElementById('popular-tools');
                  if (el) el.scrollIntoView({ behavior: 'smooth' });
                }}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-lg bg-[#FF4545] hover:bg-[#FF5450] text-[#0B0D12] font-semibold text-sm whitespace-nowrap transition-colors cursor-pointer"
              >
                <span>Explore Free Tools</span>
              </a>

              <Link
                to="/tools/"
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-lg bg-[#1C202A] hover:bg-[#222734] border border-[#292E39] hover:border-[#3A4150] text-white font-semibold text-sm whitespace-nowrap transition-colors"
              >
                <span>Browse Directory</span>
              </Link>
            </div>

            {/* Compact Trust Badges */}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-3 text-xs text-[#A1A7B3] font-medium">
              <span className="inline-flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-[#25C685]">check_circle</span>
                Free core suite
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-[#568DFF]">bolt</span>
                Instant browser export
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-[#FF4545]">lock_open</span>
                No mandatory sign-up
              </span>
            </div>
          </div>

          {/* Right Column (5 cols): Quick-Launch Studio Panel */}
          <aside aria-label="Quick-launch creator suite" className="lg:col-span-5 bg-[#171A22] border border-[#292E39] rounded-xl p-5 sm:p-6 flex flex-col gap-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#292E39]">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#FF4545]" aria-hidden="true" />
                <span className="font-bold text-sm text-white font-headline">Quick Launch</span>
              </div>
              <span className="font-mono text-xs text-[#568DFF] bg-[#001945] border border-[#2878FF]/30 px-2.5 py-0.5 rounded-full">
                5 Active Tools
              </span>
            </div>

            <div className="flex flex-col gap-2">
              {TOOLS_REGISTRY.map((tool) => (
                <Link
                  key={tool.id}
                  to={tool.path}
                  className="group flex items-center justify-between gap-3 p-3 rounded-lg bg-[#1C202A] border border-[#292E39] hover:border-[#2878FF] transition-all text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-8 h-8 rounded-md flex items-center justify-center shrink-0 ${
                      tool.category === 'Extractors' ? 'bg-[#410004] text-[#FF4545]' : 'bg-[#001945] text-[#568DFF]'
                    }`}>
                      <span className="material-symbols-outlined text-[18px]">
                        {tool.icon}
                      </span>
                    </div>
                    <span className="text-xs sm:text-sm font-semibold text-white group-hover:text-[#568DFF] transition-colors truncate">
                      {tool.name}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-[#A1A7B3] group-hover:text-white shrink-0">
                    {tool.badge || 'Ready'} →
                  </span>
                </Link>
              ))}
            </div>

            {/* Workflow Guidance Strip */}
            <div className="bg-[#0B0D12] border border-[#292E39] rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="material-symbols-outlined text-[16px] text-[#568DFF] shrink-0">
                  info
                </span>
                <span className="text-xs text-[#A1A7B3] truncate">
                  Choose a tool above and enter your real YouTube URL or video topic.
                </span>
              </div>
              <span className="text-xs font-semibold text-[#25C685] shrink-0">Ready</span>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
};
