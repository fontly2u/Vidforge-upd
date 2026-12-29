import React, { useState, useEffect } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import { TOOLS_REGISTRY } from '../../data/tools.ts';

export const SearchResultsPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const rawQuery = searchParams.get('q') || '';
  const [searchInput, setSearchInput] = useState(rawQuery);

  useEffect(() => {
    setSearchInput(rawQuery);
  }, [rawQuery]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchInput.trim()) {
      setSearchParams({ q: searchInput.trim() });
    } else {
      setSearchParams({});
    }
  };

  const cleanQuery = rawQuery.toLowerCase().trim();
  const matchingTools = TOOLS_REGISTRY.filter((tool) => {
    if (!cleanQuery) return true;
    return (
      tool.name.toLowerCase().includes(cleanQuery) ||
      tool.shortName.toLowerCase().includes(cleanQuery) ||
      tool.description.toLowerCase().includes(cleanQuery) ||
      tool.category.toLowerCase().includes(cleanQuery)
    );
  });

  const highlightMatch = (text: string, query: string) => {
    if (!query) return text;
    const parts = text.split(new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'));
    return parts.map((part, i) =>
      part.toLowerCase() === query.toLowerCase() ? (
        <mark key={i} className="bg-[#001945] text-[#568DFF] px-1 rounded-sm">
          {part}
        </mark>
      ) : (
        part
      )
    );
  };

  return (
    <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-8 flex flex-col gap-8">
      {/* Search Header Bar matching 15._search_results_state/code.html */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#292E39] pb-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-headline">
            {cleanQuery ? (
              <>Search results for “{rawQuery}”</>
            ) : (
              <>Search all creator tools</>
            )}
          </h1>
          <p className="text-sm text-[#A1A7B3]">
            {matchingTools.length} {matchingTools.length === 1 ? 'matching tool' : 'matching YouTube creator tools'} found.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <form onSubmit={handleSearchSubmit} className="relative flex items-center w-full sm:w-72">
            <span className="material-symbols-outlined text-[18px] text-[#2878FF] absolute left-3 pointer-events-none">
              search
            </span>
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Refine search..."
              className="w-full h-10 pl-9 pr-8 rounded-lg bg-[#171A22] border border-[#292E39] focus:border-[#2878FF] text-white text-sm outline-none placeholder-[#A1A7B3]"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setSearchParams({});
                }}
                className="absolute right-2.5 text-xs text-[#A1A7B3] hover:text-white"
              >
                ×
              </button>
            )}
          </form>

          {cleanQuery && (
            <Link
              to="/tools/"
              className="text-xs font-semibold text-[#A1A7B3] hover:text-white whitespace-nowrap"
            >
              Clear search ×
            </Link>
          )}
        </div>
      </div>

      {/* Results Grid matching 15._search_results_state/code.html */}
      {matchingTools.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
          {matchingTools.map((tool) => (
            <article
              key={tool.id}
              className="bg-[#1C202A] border border-[#292E39] hover:border-[#3A4150] rounded-xl p-6 flex flex-col justify-between gap-5 transition-all shadow-xl group"
            >
              <div className="flex flex-col gap-3.5">
                <div className="flex items-center justify-between">
                  <div
                    className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                      tool.category === 'Extractors'
                        ? 'bg-[#410004] text-[#FF4545]'
                        : 'bg-[#001945] text-[#568DFF]'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[20px]">
                      {tool.icon}
                    </span>
                  </div>
                  <span className="text-xs text-[#A1A7B3] bg-[#171A22] border border-[#292E39] px-2.5 py-1 rounded-full font-medium">
                    YouTube
                  </span>
                </div>

                <div className="flex flex-col gap-1.5">
                  <h2 className="text-base sm:text-lg font-bold text-white font-headline group-hover:text-[#568DFF] transition-colors">
                    {highlightMatch(tool.name, cleanQuery)}
                  </h2>
                  <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
                    {highlightMatch(tool.description, cleanQuery)}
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
          ))}
        </div>
      ) : (
        <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-10 text-center flex flex-col items-center gap-4 max-w-lg mx-auto">
          <div className="w-12 h-12 rounded-full bg-[#1C202A] border border-[#292E39] flex items-center justify-center text-[#A1A7B3]">
            <span className="material-symbols-outlined text-2xl">search_off</span>
          </div>
          <div className="flex flex-col gap-1">
            <h2 className="text-lg font-bold text-white">No tools found matching “{rawQuery}”</h2>
            <p className="text-xs sm:text-sm text-[#A1A7B3]">
              Try searching for "transcript", "thumbnail", "tags", or "title".
            </p>
          </div>
          <Link
            to="/tools/"
            className="px-5 py-2.5 rounded-lg bg-[#2878FF] hover:bg-[#568DFF] text-[#0B0D12] text-xs font-semibold transition-colors"
          >
            Browse All 5 Tools
          </Link>
        </div>
      )}
    </div>
  );
};
