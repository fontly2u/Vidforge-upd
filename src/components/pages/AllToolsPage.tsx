import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ViewState, ToolId } from '../../types/index.ts';
import { TOOLS_REGISTRY } from '../../data/tools.ts';

interface AllToolsPageProps {
  onNavigate?: (view: ViewState) => void;
  favorites: ToolId[];
  onToggleFavorite: (id: ToolId) => void;
}

export const AllToolsPage: React.FC<AllToolsPageProps> = ({
  onNavigate,
  favorites,
  onToggleFavorite,
}) => {
  const [filterQuery, setFilterQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');

  const filteredTools = TOOLS_REGISTRY.filter((tool) => {
    const matchesQuery =
      tool.name.toLowerCase().includes(filterQuery.toLowerCase()) ||
      tool.description.toLowerCase().includes(filterQuery.toLowerCase());
    return matchesQuery;
  });

  return (
    <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-8 flex flex-col gap-8">
      {/* Directory Header & Filter Bar */}
      <section className="flex flex-col gap-5 border-b border-[#292E39] pb-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-headline">
              All Creator Tools
            </h1>
            <p className="text-sm sm:text-base text-[#A1A7B3]">
              Browse active YouTube utilities and upcoming creator platform categories.
            </p>
          </div>

          <div className="relative w-full md:w-80 flex items-center">
            <span className="material-symbols-outlined text-[20px] text-[#A1A7B3] absolute left-3.5 pointer-events-none">
              search
            </span>
            <input
              type="search"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter tools by name or task..."
              className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-lg bg-[#171A22] border border-[#292E39] text-white placeholder-[#A1A7B3] text-sm focus:border-[#2878FF] focus:outline-none"
            />
          </div>
        </div>

        {/* Category Filter Chips */}
        <div className="flex flex-wrap items-center gap-2 pt-1" role="group" aria-label="Tool categories">
          <button
            type="button"
            onClick={() => setSelectedCategory('All')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              selectedCategory === 'All'
                ? 'bg-[#2878FF] text-[#0B0D12]'
                : 'bg-[#171A22] text-[#A1A7B3] border border-[#292E39] hover:text-white'
            }`}
          >
            YouTube (5 Active)
          </button>
          <span className="px-3.5 py-1.5 rounded-full bg-[#171A22] border border-[#292E39] text-[#A1A7B3] text-xs font-medium whitespace-nowrap">
            TikTok (Planned)
          </span>
          <span className="px-3.5 py-1.5 rounded-full bg-[#171A22] border border-[#292E39] text-[#A1A7B3] text-xs font-medium whitespace-nowrap">
            Instagram (Planned)
          </span>
          <span className="px-3.5 py-1.5 rounded-full bg-[#171A22] border border-[#292E39] text-[#A1A7B3] text-xs font-medium whitespace-nowrap">
            Podcast Tools (Planned)
          </span>
          <span className="px-3.5 py-1.5 rounded-full bg-[#171A22] border border-[#292E39] text-[#A1A7B3] text-xs font-medium whitespace-nowrap">
            AI Writing (Planned)
          </span>
          <span className="px-3.5 py-1.5 rounded-full bg-[#171A22] border border-[#292E39] text-[#A1A7B3] text-xs font-medium whitespace-nowrap">
            Thumbnail &amp; Image (Planned)
          </span>
        </div>
      </section>

      {/* Active YouTube Tools Grid */}
      <section className="flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold text-white font-headline">
            YouTube Suite
          </h2>
          <span className="font-mono text-xs text-[#25C685] bg-[#0D2B20] border border-[#25C685]/30 px-3 py-1 rounded-full font-medium">
            {filteredTools.length} Tools Ready
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch">
          {filteredTools.map((tool) => {
            const isFav = favorites.includes(tool.id);
            return (
              <article
                key={tool.id}
                className="bg-[#1C202A] border border-[#292E39] hover:border-[#3A4150] rounded-xl p-6 flex flex-col justify-between gap-5 transition-all shadow-xl group"
              >
                <div className="flex flex-col gap-3.5">
                  <header className="flex items-start justify-between">
                    <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                      tool.category === 'Extractors'
                        ? 'bg-[#410004] text-[#FF4545]'
                        : 'bg-[#001945] text-[#568DFF]'
                    }`}>
                      <span className="material-symbols-outlined text-[20px]">
                        {tool.icon}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-[#A1A7B3] bg-[#171A22] border border-[#292E39] px-2.5 py-1 rounded">
                        {tool.badge || tool.category}
                      </span>
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(tool.id)}
                        title={isFav ? 'Remove from favorites' : 'Add to favorites'}
                        className="text-[#A1A7B3] hover:text-[#FFB547] p-1 cursor-pointer transition-colors"
                      >
                        <span className={`material-symbols-outlined text-[20px] ${isFav ? 'text-[#FFB547]' : ''}`}>
                          {isFav ? 'star' : 'star_border'}
                        </span>
                      </button>
                    </div>
                  </header>

                  <div className="flex flex-col gap-1.5">
                    <h3 className="text-base sm:text-lg font-bold text-white group-hover:text-[#568DFF] transition-colors font-headline">
                      {tool.name}
                    </h3>
                    <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
                      {tool.description}
                    </p>
                  </div>
                </div>

                <footer className="pt-3.5 border-t border-[#292E39] flex items-center justify-between">
                  <Link
                    to={tool.path}
                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#568DFF] hover:text-white transition-colors"
                  >
                    <span>Open Tool</span>
                    <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                  </Link>
                  <span className="text-xs font-semibold text-[#25C685]">Free</span>
                </footer>
              </article>
            );
          })}
        </div>
      </section>

      {/* Expansion Architecture (Future Categories from design) */}
      <section className="bg-[#171A22] border border-[#292E39] rounded-xl p-6 flex flex-col gap-4 shadow-xl">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-white font-headline">
              Expanding Creator Ecosystem
            </h2>
            <p className="text-xs sm:text-sm text-[#A1A7B3]">
              Upcoming categories designed to plug seamlessly into the same VidForge utilitarian interface.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-[#0B0D12] border border-[#292E39] rounded-lg p-4 flex flex-col gap-1">
            <span className="text-sm font-semibold text-white">TikTok Tools</span>
            <span className="text-xs text-[#A1A7B3]">Captions &amp; Hook Formulas</span>
          </div>
          <div className="bg-[#0B0D12] border border-[#292E39] rounded-lg p-4 flex flex-col gap-1">
            <span className="text-sm font-semibold text-white">Instagram Tools</span>
            <span className="text-xs text-[#A1A7B3]">Reels &amp; Carousel Copy</span>
          </div>
          <div className="bg-[#0B0D12] border border-[#292E39] rounded-lg p-4 flex flex-col gap-1">
            <span className="text-sm font-semibold text-white">Podcast Tools</span>
            <span className="text-xs text-[#A1A7B3]">Show Notes &amp; Timecodes</span>
          </div>
          <div className="bg-[#0B0D12] border border-[#292E39] rounded-lg p-4 flex flex-col gap-1">
            <span className="text-sm font-semibold text-white">Creator Productivity</span>
            <span className="text-xs text-[#A1A7B3]">Scripts &amp; Checklists</span>
          </div>
        </div>
      </section>
    </div>
  );
};
