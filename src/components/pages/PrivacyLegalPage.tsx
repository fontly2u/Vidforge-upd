import React, { useState } from 'react';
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
          VidForge is designed as a client-side creator utility that respects user privacy by default.
        </p>
      </section>

      {/* Legal Articles */}
      <div className="flex flex-col gap-6 max-w-3xl">
        <article className="bg-[#1C202A] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3 shadow-xl">
          <h2 className="text-lg font-bold text-white font-headline flex items-center gap-2">
            <span className="material-symbols-outlined text-[#25C685] text-[20px]">shield</span>
            <span>1. Zero Personal Data Collection</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            VidForge does not require accounts, passwords, or emails. We do not maintain server-side user databases, track individual video URLs against IP addresses, or monetize your search queries.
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
            <span className="material-symbols-outlined text-[#FFB547] text-[20px]">gavel</span>
            <span>3. YouTube &amp; Google Trademark Disclaimer</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            YouTube is a registered trademark of Google LLC. VidForge is an independent utility platform and is not sponsored by, endorsed by, or directly affiliated with YouTube or Google LLC. All video titles, thumbnails, and captions extracted belong to their respective creators and copyright owners.
          </p>
        </article>

        <article className="bg-[#1C202A] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3 shadow-xl">
          <h2 className="text-lg font-bold text-white font-headline flex items-center gap-2">
            <span className="material-symbols-outlined text-[#FF4545] text-[20px]">sync</span>
            <span>4. Responsible Usage</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            Transcripts and thumbnails are provided for personal educational research, workflow acceleration, accessibility, and content improvement. Users are responsible for complying with YouTube's Terms of Service and applicable copyright laws.
          </p>
        </article>

        <article className="bg-[#1C202A] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3 shadow-xl">
          <h2 className="text-lg font-bold text-white font-headline flex items-center gap-2">
            <span className="material-symbols-outlined text-[#568DFF] text-[20px]">security</span>
            <span>5. Cloudflare Turnstile and Bot Protection</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            VidForge uses Cloudflare Turnstile, provided by Cloudflare, Inc., to help protect our website and services against automated abuse and malicious traffic.
          </p>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            Turnstile evaluates technical signals from visitors&apos; browsers to help distinguish legitimate human activity from automated requests. These signals may include IP addresses, TLS fingerprints, browser user-agent information, and the associated site key and website origin.
          </p>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            We use Invisible mode, which performs verification in the background without displaying a visible verification widget during normal operation.
          </p>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            Cloudflare processes these signals to provide its security service and may also process them to improve Turnstile&apos;s bot-detection capabilities, as described in its privacy documentation.
          </p>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            For more information about how Cloudflare processes information through Turnstile, please read the{' '}
            <a
              href="https://www.cloudflare.com/turnstile-privacy-policy/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#568DFF] hover:text-white underline underline-offset-2 transition-colors"
            >
              Cloudflare Turnstile Privacy Addendum
            </a>
            .
          </p>
        </article>
      </div>
    </div>
  );
};
