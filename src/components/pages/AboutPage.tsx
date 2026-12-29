import React from 'react';
import { Link } from 'react-router-dom';
import { TOOLS_REGISTRY } from '../../data/tools.ts';

export const AboutPage: React.FC = () => {
  return (
    <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-10 flex flex-col gap-10">
      {/* Page Header */}
      <section className="flex flex-col gap-3 max-w-3xl border-b border-[#292E39] pb-8">
        <span className="font-mono text-xs text-[#568DFF] uppercase tracking-wider">
          About VidForge
        </span>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight font-display">
          Independent YouTube Creator Tools. Built for Speed.
        </h1>
        <p className="text-base sm:text-lg text-[#A1A7B3] leading-relaxed">
          VidForge is an independent YouTube creator toolkit built to help digital creators extract spoken transcripts, verify thumbnail assets, inspect public video tags, summarize long transcripts, and craft strategy-backed titles without sign-up walls or subscription traps.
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
            Open any tool directly in your browser. Paste a public YouTube link, transcript text, or video topic and export TXT, SRT, VTT, or verified JPEG files in seconds with no mandatory login.
          </p>
        </div>

        <div className="bg-[#1C202A] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3 shadow-xl">
          <div className="w-10 h-10 rounded-lg bg-[#001945] text-[#568DFF] flex items-center justify-center">
            <span className="material-symbols-outlined text-[20px]">visibility_off</span>
          </div>
          <h2 className="text-lg font-bold text-white font-headline">Account-Free Privacy</h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            Pinned favourites and recent tool shortcuts stay inside your browser&apos;s localStorage. Live transcription, metadata lookups, and AI drafting run statelessly on server endpoints without user accounts or saved transcript history.
          </p>
        </div>

        <div className="bg-[#1C202A] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3 shadow-xl">
          <div className="w-10 h-10 rounded-lg bg-[#0D2B20] text-[#25C685] flex items-center justify-center">
            <span className="material-symbols-outlined text-[20px]">dark_mode</span>
          </div>
          <h2 className="text-lg font-bold text-white font-headline">Obsidian Dark Studio</h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            Designed with high-contrast dark surfaces, 44px mobile touch targets, and distraction-free spacing so solo creators can research and package videos comfortably on phones or desktops.
          </p>
        </div>
      </div>

      {/* Active 5-Tool Suite Links */}
      <section className="bg-[#171A22] border border-[#292E39] rounded-xl p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg sm:text-xl font-bold text-white font-headline">
            Explore VidForge&apos;s 5 YouTube Tools
          </h2>
          <Link
            to="/tools/"
            className="text-xs sm:text-sm font-semibold text-[#568DFF] hover:text-white transition-colors"
          >
            Open Tools Directory →
          </Link>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {TOOLS_REGISTRY.map((tool) => (
            <Link
              key={tool.id}
              to={tool.path}
              className="bg-[#1C202A] border border-[#292E39] hover:border-[#2878FF] rounded-lg p-4 flex flex-col gap-1.5 transition-colors"
            >
              <span className="text-sm font-bold text-white">{tool.name}</span>
              <span className="text-xs text-[#A1A7B3] leading-relaxed">{tool.description}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Creator FAQ Callout */}
      <section className="bg-[#171A22] border border-[#292E39] rounded-xl p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="flex flex-col gap-2 max-w-xl">
          <h2 className="text-xl font-bold text-white font-headline">
            Questions about transcripts, thumbnails, or data handling?
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3]">
            Read our Help &amp; FAQs or review our Privacy &amp; Legal Notices to understand exact tool limits and browser storage controls.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            to="/help/"
            className="px-5 py-2.5 rounded-lg bg-[#2878FF] hover:bg-[#568DFF] text-[#0B0D12] font-semibold text-sm whitespace-nowrap transition-colors inline-block"
          >
            View Help &amp; FAQs →
          </Link>
          <Link
            to="/privacy/"
            className="px-4 py-2.5 rounded-lg bg-[#1C202A] border border-[#292E39] hover:border-[#3A4150] text-white font-semibold text-sm whitespace-nowrap transition-colors inline-block"
          >
            Privacy Notices
          </Link>
        </div>
      </section>
    </div>
  );
};
