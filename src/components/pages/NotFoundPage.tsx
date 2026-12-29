import React from 'react';
import { Link } from 'react-router-dom';
import { TOOLS_REGISTRY } from '../../data/tools.ts';

export const NotFoundPage: React.FC = () => {
  return (
    <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-16 flex flex-col items-center justify-center text-center gap-6">
      <div className="inline-flex items-center gap-2 bg-[#1C202A] border border-[#292E39] px-3.5 py-1 rounded-full">
        <span className="w-2 h-2 rounded-full bg-[#FF4545]" aria-hidden="true" />
        <span className="text-xs font-mono font-semibold text-white">404 — Route Not Found</span>
      </div>

      <div className="flex flex-col gap-2 max-w-md">
        <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight font-display">
          We couldn't find that page.
        </h1>
        <p className="text-sm sm:text-base text-[#A1A7B3] leading-relaxed">
          The link you followed may be broken or the route does not exist. Choose one of our free YouTube creator tools below to get back on track.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
        <Link
          to="/"
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2.5 rounded-lg bg-[#FF4545] hover:bg-[#FF5450] text-[#0B0D12] font-semibold text-sm transition-colors"
        >
          <span className="material-symbols-outlined text-[18px]">home</span>
          <span>Back to Homepage</span>
        </Link>
        <Link
          to="/tools/"
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2.5 rounded-lg bg-[#1C202A] hover:bg-[#222734] border border-[#292E39] text-white font-semibold text-sm transition-colors"
        >
          <span>Explore All Tools</span>
        </Link>
      </div>

      {/* Quick Tool Links */}
      <div className="mt-8 pt-8 border-t border-[#292E39] w-full max-w-xl flex flex-col gap-3">
        <span className="text-xs font-semibold text-[#A1A7B3] uppercase tracking-wider">
          Popular Utilities
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
          {TOOLS_REGISTRY.slice(0, 4).map((t) => (
            <Link
              key={t.id}
              to={t.path}
              className="p-3 rounded-lg bg-[#171A22] border border-[#292E39] hover:border-[#2878FF] flex items-center gap-3 group transition-colors"
            >
              <span className="material-symbols-outlined text-[18px] text-[#2878FF]">
                {t.icon}
              </span>
              <span className="text-xs font-semibold text-white group-hover:text-[#568DFF] transition-colors truncate">
                {t.shortName}
              </span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
};
