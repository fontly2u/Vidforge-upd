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
  const [selectedCategory, setSelectedCategory] = useState<'All' | 'Extractors' | 'Optimization' | 'Generation'>('All');

  const filteredTools = TOOLS_REGISTRY.filter((tool) => {
    const matchesCategory = selectedCategory === 'All' || tool.category === selectedCategory;
    const matchesQuery =
      tool.name.toLowerCase().includes(filterQuery.toLowerCase()) ||
      tool.description.toLowerCase().includes(filterQuery.toLowerCase());
    return matchesCategory && matchesQuery;
  });

  const categories: Array<{ id: 'All' | 'Extractors' | 'Optimization' | 'Generation'; label: string }> = [
    { id: 'All', label: 'All YouTube Tools (5)' },
    { id: 'Extractors', label: 'Extractors (2)' },
    { id: 'Optimization', label: 'Optimization (2)' },
    { id: 'Generation', label: 'Generation (1)' },
  ];

  return (
    <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-8 flex flex-col gap-8">
      {/* Directory Header & Filter Bar */}
      <section className="flex flex-col gap-5 border-b border-[#292E39] pb-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-headline">
              All YouTube Creator Tools
            </h1>
            <p className="text-sm sm:text-base text-[#A1A7B3]">
              Compare all five free VidForge utilities by input format, output type, and workflow stage.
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
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                selectedCategory === cat.id
                  ? 'bg-[#2878FF] text-[#0B0D12]'
                  : 'bg-[#171A22] text-[#A1A7B3] border border-[#292E39] hover:text-white'
              }`}
            >
              {cat.label}
            </button>
          ))}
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

      {/* Active Tools Quick Comparison */}
      <section className="bg-[#171A22] border border-[#292E39] rounded-xl p-6 flex flex-col gap-4 shadow-xl">
        <div className="flex flex-col gap-1">
          <h2 className="text-base sm:text-lg font-bold text-white font-headline">
            Active Tools Comparison: Inputs, Outputs &amp; Limits
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3]">
            Choose the right tool based on what you already have—a YouTube link, a raw transcript, or a video topic.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[#292E39] text-[#A1A7B3]">
                <th className="py-2.5 pr-4 font-semibold">Tool</th>
                <th className="py-2.5 pr-4 font-semibold">Accepted Input</th>
                <th className="py-2.5 pr-4 font-semibold">Output</th>
                <th className="py-2.5 font-semibold">Key Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#292E39]/60 text-[#D4D8E1]">
              <tr>
                <td className="py-3 pr-4 font-semibold text-white whitespace-nowrap">
                  <Link to="/tools/transcript-generator/" className="text-[#568DFF] hover:underline">
                    Transcript Generator
                  </Link>
                </td>
                <td className="py-3 pr-4">Full public YouTube URL (watch, Shorts, youtu.be, embed, live)</td>
                <td className="py-3 pr-4">Verbatim spoken text with [mm:ss] timestamps; TXT, SRT, VTT</td>
                <td className="py-3">Full URL required (no bare 11-char IDs); direct Summarizer handover</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-semibold text-white whitespace-nowrap">
                  <Link to="/tools/thumbnail-downloader/" className="text-[#568DFF] hover:underline">
                    Thumbnail Downloader
                  </Link>
                </td>
                <td className="py-3 pr-4">YouTube URL or 11-character video ID</td>
                <td className="py-3 pr-4">Verified MaxRes (1280×720), SD (640×480), HQ (480×360), MQ (320×180) JPEGs</td>
                <td className="py-3">Detects &amp; blocks 120×90 placeholder images automatically</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-semibold text-white whitespace-nowrap">
                  <Link to="/tools/tags-extractor/" className="text-[#568DFF] hover:underline">
                    Tags Extractor &amp; Generator
                  </Link>
                </td>
                <td className="py-3 pr-4">Mode A: URL or video ID · Mode B: Topic (3–240 chars) + optional title</td>
                <td className="py-3 pr-4">Public tags + video details (Mode A) or categorized tags (Mode B)</td>
                <td className="py-3">Respects 500-character YouTube Studio tag budget; filters generic spam</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-semibold text-white whitespace-nowrap">
                  <Link to="/tools/title-description-generator/" className="text-[#568DFF] hover:underline">
                    Title &amp; Description Generator
                  </Link>
                </td>
                <td className="py-3 pr-4">Topic, summary, target audience, category, tone, optional keywords</td>
                <td className="py-3 pr-4">Content analysis, 10 strategy-explained titles, description, hashtags</td>
                <td className="py-3">Shows character counts; never invents chapters or links</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-semibold text-white whitespace-nowrap">
                  <Link to="/tools/transcript-summarizer/" className="text-[#568DFF] hover:underline">
                    Transcript Summarizer
                  </Link>
                </td>
                <td className="py-3 pr-4">Pasted transcript text (30–48,000 characters) + optional reference URL</td>
                <td className="py-3 pr-4">Key Points, Short, Detailed, Takeaways, and Chapters (+ TXT export)</td>
                <td className="py-3">Chunks transcripts over 12,000 chars automatically; preserves real timestamps</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Expansion Architecture (Future Categories from design) */}
      <section className="bg-[#171A22] border border-[#292E39] rounded-xl p-6 flex flex-col gap-4 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-white font-headline">
              Planned Ecosystem Roadmap
            </h2>
            <p className="text-xs sm:text-sm text-[#A1A7B3]">
              Future creator categories planned around the same browser-first workflow (not yet released).
            </p>
          </div>
          <Link
            to="/help/"
            className="text-xs font-semibold text-[#568DFF] hover:text-white transition-colors"
          >
            Read Creator FAQs →
          </Link>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-[#0B0D12] border border-[#292E39] rounded-lg p-4 flex flex-col gap-1">
            <span className="text-sm font-semibold text-white">TikTok Tools</span>
            <span className="text-xs text-[#A1A7B3]">Planned · Captions &amp; Hook Formulas</span>
          </div>
          <div className="bg-[#0B0D12] border border-[#292E39] rounded-lg p-4 flex flex-col gap-1">
            <span className="text-sm font-semibold text-white">Instagram Tools</span>
            <span className="text-xs text-[#A1A7B3]">Planned · Reels &amp; Carousel Copy</span>
          </div>
          <div className="bg-[#0B0D12] border border-[#292E39] rounded-lg p-4 flex flex-col gap-1">
            <span className="text-sm font-semibold text-white">Podcast Tools</span>
            <span className="text-xs text-[#A1A7B3]">Planned · Show Notes &amp; Timecodes</span>
          </div>
          <div className="bg-[#0B0D12] border border-[#292E39] rounded-lg p-4 flex flex-col gap-1">
            <span className="text-sm font-semibold text-white">Creator Productivity</span>
            <span className="text-xs text-[#A1A7B3]">Planned · Scripts &amp; Checklists</span>
          </div>
        </div>
      </section>
    </div>
  );
};
