import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { CreatorTool, ToolId } from '../types/index.ts';
import { TOOLS_REGISTRY, getToolPath } from '../data/tools.ts';

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTool?: (toolId: ToolId) => void;
}

export const SearchModal: React.FC<SearchModalProps> = ({
  isOpen,
  onClose,
  onSelectTool,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 50);
    } else {
      setQuery('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const filteredTools = TOOLS_REGISTRY.filter((tool) => {
    const q = query.toLowerCase().trim();
    if (!q) return true;
    return (
      tool.name.toLowerCase().includes(q) ||
      tool.shortName.toLowerCase().includes(q) ||
      tool.description.toLowerCase().includes(q) ||
      tool.category.toLowerCase().includes(q)
    );
  });

  const handleSelectTool = (tool: CreatorTool) => {
    if (onSelectTool) {
      onSelectTool(tool.id);
    }
    navigate(tool.path);
    onClose();
  };

  const handleFullSearchSubmit = () => {
    if (query.trim()) {
      navigate(`/search?q=${encodeURIComponent(query.trim())}`);
      onClose();
    }
  };

  return (
    <div 
      className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4 bg-black/75 backdrop-blur-xs"
      onClick={onClose}
    >
      <div 
        className="w-full max-w-xl bg-[#171A22] border border-[#292E39] rounded-xl shadow-2xl overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Bar */}
        <form 
          onSubmit={(e) => {
            e.preventDefault();
            if (filteredTools.length === 1) {
              handleSelectTool(filteredTools[0]);
            } else {
              handleFullSearchSubmit();
            }
          }}
          className="relative flex items-center border-b border-[#292E39] px-4 py-3.5 bg-[#1C202A]"
        >
          <span className="material-symbols-outlined text-[#2878FF] text-[22px] mr-3">
            search
          </span>
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search all YouTube creator tools... (e.g. transcript, tags, thumbnail)"
            className="w-full bg-transparent text-white text-[15px] placeholder-[#A1A7B3] outline-none"
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
            }}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-[#A1A7B3] hover:text-white p-1 text-sm font-label mr-2 cursor-pointer"
            >
              Clear
            </button>
          )}
          <kbd className="px-2 py-0.5 text-[11px] font-mono text-[#A1A7B3] bg-[#0B0D12] border border-[#292E39] rounded">
            ESC
          </kbd>
        </form>

        {/* Results List */}
        <div className="max-h-[380px] overflow-y-auto p-2 flex flex-col gap-1.5">
          {filteredTools.length > 0 ? (
            filteredTools.map((tool) => (
              <button
                key={tool.id}
                type="button"
                onClick={() => handleSelectTool(tool)}
                className="w-full text-left p-3 rounded-lg hover:bg-[#1C202A] border border-transparent hover:border-[#292E39] transition-all flex items-start gap-3.5 group cursor-pointer"
              >
                <div className="w-10 h-10 rounded-md bg-[#0B0D12] border border-[#292E39] flex items-center justify-center shrink-0 group-hover:border-[#2878FF]/50 text-[#2878FF] transition-colors">
                  <span className="material-symbols-outlined text-[20px]">
                    {tool.icon}
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-white text-sm group-hover:text-[#568DFF] transition-colors">
                      {tool.name}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#0B0D12] text-[#A1A7B3] border border-[#292E39]">
                      {tool.category}
                    </span>
                  </div>
                  <p className="text-xs text-[#A1A7B3] line-clamp-1 mt-0.5">
                    {tool.description}
                  </p>
                </div>
                <span className="material-symbols-outlined text-[#A1A7B3] text-[18px] opacity-0 group-hover:opacity-100 transition-opacity self-center">
                  arrow_forward
                </span>
              </button>
            ))
          ) : (
            <div className="py-10 text-center text-[#A1A7B3] flex flex-col items-center gap-2">
              <span className="material-symbols-outlined text-3xl text-[#A1A7B3]">
                search_off
              </span>
              <p className="text-sm">No creator tools found matching "{query}"</p>
              <button
                type="button"
                onClick={handleFullSearchSubmit}
                className="text-xs text-[#568DFF] hover:underline mt-1 cursor-pointer"
              >
                Search on dedicated results page →
              </button>
            </div>
          )}

          {query.trim() && (
            <button
              type="button"
              onClick={handleFullSearchSubmit}
              className="mt-1 p-2.5 rounded-lg bg-[#0B0D12] border border-[#292E39] hover:border-[#2878FF] text-xs font-semibold text-[#568DFF] flex items-center justify-between transition-colors cursor-pointer"
            >
              <span>View full search results page for "{query}"</span>
              <span className="material-symbols-outlined text-[16px]">open_in_new</span>
            </button>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-4 py-2.5 bg-[#0B0D12] border-t border-[#292E39] flex items-center justify-between text-xs text-[#A1A7B3]">
          <div className="flex items-center gap-3">
            <span><kbd className="font-mono bg-[#171A22] px-1.5 py-0.5 rounded border border-[#292E39]">ENTER</kbd> Open / Search</span>
            <span><kbd className="font-mono bg-[#171A22] px-1.5 py-0.5 rounded border border-[#292E39]">ESC</kbd> Close</span>
          </div>
          <span>100% Free · No Account Required</span>
        </div>
      </div>
    </div>
  );
};
