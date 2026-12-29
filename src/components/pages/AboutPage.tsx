import React from 'react';
import { Link } from 'react-router-dom';

export const AboutPage: React.FC = () => {
  return (
    <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-10 flex flex-col gap-10">
      {/* Page Header */}
      <section className="flex flex-col gap-3 max-w-3xl border-b border-[#292E39] pb-8">
        <span className="font-mono text-xs text-[#568DFF] uppercase tracking-wider">
          Manifesto &amp; Philosophy
        </span>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight font-display">
          Independent Creator Tools. Built for Speed.
        </h1>
        <p className="text-base sm:text-lg text-[#A1A7B3] leading-relaxed">
          VidForge is an independent productivity suite designed to help digital creators produce, optimize, and understand their YouTube content without sign-up walls, telemetry bloat, or subscription traps.
        </p>
      </section>

      {/* Core Principles Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-[#1C202A] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3 shadow-xl">
          <div className="w-10 h-10 rounded-lg bg-[#410004] text-[#FF4545] flex items-center justify-center">
            <span className="material-symbols-outlined text-[20px]">bolt</span>
          </div>
          <h2 className="text-lg font-bold text-white font-headline">Zero-Friction Access</h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            Every core tool operates directly in your browser. Paste a link or working text, get the output, and export your files in seconds. No credit cards, no mandatory logins.
          </p>
        </div>

        <div className="bg-[#1C202A] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3 shadow-xl">
          <div className="w-10 h-10 rounded-lg bg-[#001945] text-[#568DFF] flex items-center justify-center">
            <span className="material-symbols-outlined text-[20px]">visibility_off</span>
          </div>
          <h2 className="text-lg font-bold text-white font-headline">Local Privacy First</h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            Your pinned favourites and recent tool history stay strictly inside your browser&apos;s local storage. VidForge does not maintain user accounts, track channel analytics, or save retrieved transcripts to a database.
          </p>
        </div>

        <div className="bg-[#1C202A] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3 shadow-xl">
          <div className="w-10 h-10 rounded-lg bg-[#0D2B20] text-[#25C685] flex items-center justify-center">
            <span className="material-symbols-outlined text-[20px]">dark_mode</span>
          </div>
          <h2 className="text-lg font-bold text-white font-headline">Obsidian Dark Canvas</h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            Crafted with deep obsidian tones (#0B0D12) and elevated slate surfaces to minimize eye fatigue during late-night editing, research, and post-production sessions.
          </p>
        </div>
      </div>

      {/* Creator FAQ Callout */}
      <section className="bg-[#171A22] border border-[#292E39] rounded-xl p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="flex flex-col gap-2 max-w-xl">
          <h2 className="text-xl font-bold text-white font-headline">
            Have questions about captions, thumbnails, or usage?
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3]">
            Explore our comprehensive Help Centre to learn how YouTube captions work, resolution details, and tips for optimizing video metadata.
          </p>
        </div>
        <Link
          to="/help/"
          className="px-5 py-2.5 rounded-lg bg-[#2878FF] hover:bg-[#568DFF] text-[#0B0D12] font-semibold text-sm whitespace-nowrap transition-colors inline-block"
        >
          View Help &amp; FAQs →
        </Link>
      </section>
    </div>
  );
};
