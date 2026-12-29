import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ViewState } from '../../types/index.ts';

interface PrivacyLegalPageProps {
  onNavigate?: (view: ViewState) => void;
  onClearAllLocalData: () => void;
}

export const PrivacyLegalPage: React.FC<PrivacyLegalPageProps> = ({
  onNavigate,
  onClearAllLocalData,
}) => {
  const [cleared, setCleared] = useState(false);

  const handleClear = () => {
    onClearAllLocalData();
    setCleared(true);
    setTimeout(() => setCleared(false), 2500);
  };

  return (
    <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-10 flex flex-col gap-10">
      {/* Header */}
      <section className="flex flex-col gap-3 max-w-3xl border-b border-[#292E39] pb-8">
        <span className="font-mono text-xs text-[#568DFF] uppercase tracking-wider">
          Transparency &amp; Terms
        </span>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight font-display">
          Privacy Policy &amp; Legal Notices
        </h1>
        <p className="text-base sm:text-lg text-[#A1A7B3] leading-relaxed">
          VidForge is designed as an account-free creator utility that minimizes data retention by default.
        </p>
      </section>

      {/* Legal Articles */}
      <div className="flex flex-col gap-6 max-w-3xl">
        <article className="bg-[#1C202A] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3 shadow-xl">
          <h2 className="text-lg font-bold text-white font-headline flex items-center gap-2">
            <span className="material-symbols-outlined text-[#25C685] text-[20px]">shield</span>
            <span>1. Account-Free, Stateless Processing</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            VidForge does not require accounts, passwords, or emails. When you request a transcript, public metadata lookup, tag suggestions, title ideas, or a transcript summary, your input is processed statelessly to return your result—VidForge does not save submitted URLs, transcripts, or user profiles to a persistent database.
          </p>
        </article>

        <article className="bg-[#1C202A] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3 shadow-xl">
          <h2 className="text-lg font-bold text-white font-headline flex items-center gap-2">
            <span className="material-symbols-outlined text-[#2878FF] text-[20px]">storage</span>
            <span>2. Browser Local Storage</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            We store tool preferences (e.g. pinned favorite tools and recently used shortcuts) purely inside your browser's local storage (`localStorage`). This data never leaves your device and can be erased at any time below.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={handleClear}
              className={`px-4 py-2 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                cleared
                  ? 'bg-[#0D2B20] border-[#25C685] text-[#25C685]'
                  : 'bg-[#171A22] border-[#292E39] text-white hover:border-[#FF5449] hover:text-[#FF5449]'
              }`}
            >
              {cleared ? 'All Browser Data Cleared!' : 'Clear All Stored VidForge Data'}
            </button>
          </div>
        </article>

        <article className="bg-[#1C202A] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3 shadow-xl">
          <h2 className="text-lg font-bold text-white font-headline flex items-center gap-2">
            <span className="material-symbols-outlined text-[#568DFF] text-[20px]">monitoring</span>
            <span>3. Website Analytics (Google Analytics 4)</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            VidForge uses Google Analytics 4 to understand website traffic and how the site is used. Google may collect usage information such as page views, device and browser information, and site interactions. VidForge does not send submitted video URLs, transcripts, search query text, or generated outputs as analytics parameters, and analytics data is processed according to Google&apos;s applicable privacy policies.
          </p>
        </article>

        <article className="bg-[#1C202A] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3 shadow-xl">
          <h2 className="text-lg font-bold text-white font-headline flex items-center gap-2">
            <span className="material-symbols-outlined text-[#FFB547] text-[20px]">gavel</span>
            <span>4. YouTube &amp; Google Trademark Disclaimer</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            YouTube is a registered trademark of Google LLC. VidForge is an independent utility platform and is not sponsored by, endorsed by, or directly affiliated with YouTube or Google LLC. All video titles, thumbnails, and captions extracted belong to their respective creators and copyright owners.
          </p>
        </article>

        <article className="bg-[#1C202A] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3 shadow-xl">
          <h2 className="text-lg font-bold text-white font-headline flex items-center gap-2">
            <span className="material-symbols-outlined text-[#FF4545] text-[20px]">sync</span>
            <span>5. Responsible Usage</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            Transcripts and thumbnails are provided for personal educational research, workflow acceleration, accessibility, and content improvement. Users are responsible for complying with YouTube's Terms of Service and applicable copyright laws.
          </p>
        </article>

        <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <span className="text-xs sm:text-sm text-[#A1A7B3]">
            Looking for tool instructions or usage answers?
          </span>
          <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm font-semibold">
            <Link to="/tools/" className="text-[#568DFF] hover:text-white transition-colors">
              All Tools →
            </Link>
            <Link to="/help/" className="text-[#568DFF] hover:text-white transition-colors">
              Help &amp; FAQs →
            </Link>
            <Link to="/about/" className="text-[#A1A7B3] hover:text-white transition-colors">
              About VidForge →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
