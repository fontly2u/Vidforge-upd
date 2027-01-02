import React, { useState, useEffect } from 'react';
import { Routes, Route, Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ToolId } from './types/index.ts';
import { TOOLS_REGISTRY, getToolByPath } from './data/tools.ts';
import { VIDFORGE_FAQS } from './data/faqs.ts';
import { Header } from './components/Header.tsx';
import { Footer } from './components/Footer.tsx';
import { SearchModal } from './components/SearchModal.tsx';
import { QuickStudioPanel } from './components/QuickStudioPanel.tsx';
import { RecentlyUsedBar } from './components/RecentlyUsedBar.tsx';
import { PWAInstallBanner } from './components/PWAInstallBanner.tsx';
import { PWAStatusBars } from './components/PWAStatusBars.tsx';
import { SeoHead } from './components/SeoHead.tsx';
import { GoogleAnalytics } from './components/GoogleAnalytics.tsx';
import { usePortraitOrientationLock } from './hooks/usePortraitOrientationLock.ts';

// Core Tool Views
import { TranscriptGenerator } from './components/tools/TranscriptGenerator.tsx';
import { ThumbnailDownloader } from './components/tools/ThumbnailDownloader.tsx';
import { TagsExtractorGenerator } from './components/tools/TagsExtractorGenerator.tsx';
import { TitleDescriptionGenerator } from './components/tools/TitleDescriptionGenerator.tsx';
import { TranscriptSummarizer } from './components/tools/TranscriptSummarizer.tsx';

// Pages
import { AllToolsPage } from './components/pages/AllToolsPage.tsx';
import { AboutPage } from './components/pages/AboutPage.tsx';
import { HelpFaqPage } from './components/pages/HelpFaqPage.tsx';
import { PrivacyLegalPage } from './components/pages/PrivacyLegalPage.tsx';
import { SearchResultsPage } from './components/pages/SearchResultsPage.tsx';
import { NotFoundPage } from './components/pages/NotFoundPage.tsx';
import { BlogIndexPage } from './components/blog/BlogIndexPage.tsx';
import { BlogArticlePage } from './components/blog/BlogArticlePage.tsx';
import { BlogTaxonomyPage } from './components/blog/BlogTaxonomyPage.tsx';
import { consumeArticleAttribution, trackArticleConversionEvent } from './utils/conversionAnalytics.ts';

const AdminApp = React.lazy(() => import('./components/admin/AdminApp.tsx'));

export const App: React.FC = () => {
  usePortraitOrientationLock();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchModalOpen, setSearchModalOpen] = useState(false);

  // Cross-tool data handover
  const [sharedTranscript, setSharedTranscript] = useState<string>('');
  const [sharedTranscriptVersion, setSharedTranscriptVersion] = useState<number>(0);
  const [sharedUrl, setSharedUrl] = useState<string>('');
  const [sharedHandoverUrl, setSharedHandoverUrl] = useState<string>('');

  // Local storage state for favorites and recents (empty until user saves or visits tools)
  const [favorites, setFavorites] = useState<ToolId[]>(() => {
    try {
      const saved = localStorage.getItem('vidforge_favorites');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [recentTools, setRecentTools] = useState<{ id: ToolId; timestamp: string }[]>(() => {
    try {
      const saved = localStorage.getItem('vidforge_recents');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  // Save favorites to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('vidforge_favorites', JSON.stringify(favorites));
    } catch {
      // Ignore
    }
  }, [favorites]);

  // Save recents to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('vidforge_recents', JSON.stringify(recentTools));
    } catch {
      // Ignore
    }
  }, [recentTools]);

  const toggleFavorite = (toolId: ToolId) => {
    setFavorites((prev) =>
      prev.includes(toolId) ? prev.filter((id) => id !== toolId) : [...prev, toolId]
    );
  };

  const handleClearHistory = () => {
    setRecentTools([]);
    localStorage.removeItem('vidforge_recents');
  };

  const handleClearAllLocalData = () => {
    setFavorites([]);
    setRecentTools([]);
    localStorage.removeItem('vidforge_favorites');
    localStorage.removeItem('vidforge_recents');
    localStorage.removeItem('vidforge_pwa_dismissed');
  };

  const logRecentTool = (toolId: ToolId) => {
    setRecentTools((prev) => {
      const filtered = prev.filter((r) => r.id !== toolId);
      return [{ id: toolId, timestamp: 'Just now' }, ...filtered.slice(0, 4)];
    });
  };

  // Track route changes: scroll to top, record visited tools in recents, and log article-to-tool attribution
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });

    const tool = getToolByPath(location.pathname);
    if (tool) {
      logRecentTool(tool.id);
      const attributedSlug = consumeArticleAttribution();
      if (attributedSlug) {
        void trackArticleConversionEvent('tool_launch_from_article', attributedSlug, tool.id);
      }
    }
  }, [location.pathname]);

  const isAdminRoute =
    location.pathname === '/admin' || location.pathname.startsWith('/admin/');

  const handleSendToSummarizer = (transcript: string, url?: string) => {
    const trimmedUrl = url ? url.trim() : '';
    setSharedTranscript(transcript);
    setSharedHandoverUrl(trimmedUrl);
    if (trimmedUrl) setSharedUrl(trimmedUrl);
    setSharedTranscriptVersion((v) => v + 1);
    navigate('/tools/transcript-summarizer/');
  };

  const homeElement = (
    <div className="flex flex-col gap-10">
      {/* Quick-Launch Hero Studio Panel */}
      <QuickStudioPanel
        onOpenSearch={() => setSearchModalOpen(true)}
      />

      {/* Returning Visitor Bar (if favorites or recents exist) */}
      <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6">
        <RecentlyUsedBar
          favorites={favorites}
          recentTools={recentTools}
          onClearHistory={handleClearHistory}
          onToggleFavorite={toggleFavorite}
        />
      </div>

      {/* Popular YouTube Tools Grid Section */}
      <section id="popular-tools" className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-7">
          <div className="flex flex-col gap-1">
            <span className="font-mono text-xs text-[#568DFF] uppercase tracking-wider">
              01 / Core Suite
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-white font-headline">
              Popular YouTube Tools
            </h2>
            <p className="text-sm text-[#A1A7B3]">
              Five focused, browser-ready utilities built for everyday creator workflows.
            </p>
          </div>
          <Link
            to="/tools/"
            className="text-xs sm:text-sm font-semibold text-[#568DFF] hover:text-white transition-colors self-start sm:self-end"
          >
            View all categories →
          </Link>
        </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch">
                {TOOLS_REGISTRY.map((tool) => {
                  const isFav = favorites.includes(tool.id);
                  return (
                    <article
                      key={tool.id}
                      className="bg-[#1C202A] border border-[#292E39] hover:border-[#3A4150] rounded-xl p-6 flex flex-col justify-between gap-5 transition-all shadow-xl group"
                    >
                      <div className="flex flex-col gap-3.5">
                        <header className="flex items-center justify-between gap-3">
                          <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                            tool.category === 'Extractors'
                              ? 'bg-[#410004] text-[#FF4545]'
                              : 'bg-[#001945] text-[#568DFF]'
                          }`}>
                            <span className="material-symbols-outlined text-[20px]">
                              {tool.icon}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] text-[#A1A7B3] bg-[#171A22] border border-[#292E39] px-2.5 py-1 rounded">
                              {tool.badge || 'Ready'}
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleFavorite(tool.id)}
                              title={isFav ? 'Remove from favorites' : 'Add to favorites'}
                              className="text-[#A1A7B3] hover:text-[#FFB547] p-1 cursor-pointer transition-colors"
                            >
                              <span className={`material-symbols-outlined text-[18px] ${isFav ? 'text-[#FFB547]' : ''}`}>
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

                      <footer className="pt-3.5 border-t border-[#292E39] flex items-center justify-between gap-3">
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

                {/* Future Roadmap Card (matching design reference) */}
                <article className="bg-[#171A22] border border-dashed border-[#292E39] rounded-xl p-6 flex flex-col justify-between gap-5">
                  <div className="flex flex-col gap-3.5">
                    <header className="flex items-center justify-between gap-3">
                      <div className="w-10 h-10 rounded-lg bg-[#1C202A] flex items-center justify-center text-[#A1A7B3] shrink-0">
                        <span className="material-symbols-outlined text-[20px]">grid_view</span>
                      </div>
                      <span className="font-mono text-[11px] text-[#A1A7B3] bg-[#1C202A] border border-[#292E39] px-2.5 py-1 rounded">
                        Roadmap
                      </span>
                    </header>

                    <div className="flex flex-col gap-2">
                      <h3 className="text-base sm:text-lg font-bold text-white font-headline">
                        More Creator Platforms
                      </h3>
                      <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
                        Architected to expand into short-form video, podcasts, and AI scriptwriting workflows.
                      </p>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <span className="text-[11px] text-[#A1A7B3] bg-[#1C202A] border border-[#292E39] px-2 py-0.5 rounded">
                          TikTok
                        </span>
                        <span className="text-[11px] text-[#A1A7B3] bg-[#1C202A] border border-[#292E39] px-2 py-0.5 rounded">
                          Instagram
                        </span>
                        <span className="text-[11px] text-[#A1A7B3] bg-[#1C202A] border border-[#292E39] px-2 py-0.5 rounded">
                          Podcasts
                        </span>
                      </div>
                    </div>
                  </div>

                  <footer className="pt-3.5 border-t border-[#292E39]">
                    <Link
                      to="/tools/"
                      className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#A1A7B3] hover:text-white transition-colors"
                    >
                      <span>Explore Directory</span>
                      <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                    </Link>
                  </footer>
                </article>
              </div>
            </section>

            {/* Workflow: How VidForge Works (matching 1._homepage_desktop/code.html) */}
            <section className="bg-[#171A22] border-y border-[#292E39] py-14">
              <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6">
                <div className="flex flex-col gap-1 mb-8">
                  <span className="font-mono text-xs text-[#568DFF] uppercase tracking-wider">
                    02 / Workflow
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-bold text-white font-headline">
                    How VidForge works
                  </h2>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="bg-[#1C202A] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3 shadow-lg">
                    <div className="flex items-center justify-between">
                      <div className="w-9 h-9 rounded bg-[#001945] text-[#568DFF] flex items-center justify-center font-mono text-sm font-bold">
                        01
                      </div>
                      <span className="font-mono text-xs text-[#A1A7B3]">Select</span>
                    </div>
                    <h3 className="text-base sm:text-lg font-bold text-white font-headline">
                      Choose a tool
                    </h3>
                    <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
                      Pick the transcript, thumbnail, tag, or title utility you need from the top bar or directory.
                    </p>
                  </div>

                  <div className="bg-[#1C202A] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3 shadow-lg">
                    <div className="flex items-center justify-between">
                      <div className="w-9 h-9 rounded bg-[#410004] text-[#FF4545] flex items-center justify-center font-mono text-sm font-bold">
                        02
                      </div>
                      <span className="font-mono text-xs text-[#A1A7B3]">Input</span>
                    </div>
                    <h3 className="text-base sm:text-lg font-bold text-white font-headline">
                      Enter link or topic
                    </h3>
                    <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
                      Paste a public YouTube URL or describe your video topic and target audience.
                    </p>
                  </div>

                  <div className="bg-[#1C202A] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3 shadow-lg">
                    <div className="flex items-center justify-between">
                      <div className="w-9 h-9 rounded bg-[#0D2B20] text-[#25C685] flex items-center justify-center font-mono text-sm font-bold">
                        03
                      </div>
                      <span className="font-mono text-xs text-[#A1A7B3]">Export</span>
                    </div>
                    <h3 className="text-base sm:text-lg font-bold text-white font-headline">
                      Get clean output
                    </h3>
                    <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
                      Copy, edit, or download clean formats like TXT, SRT, VTT, or verified 1280×720 MaxRes thumbnails.
                    </p>
                  </div>
                </div>

                {/* Connected 5-Tool Workflow Chain */}
                <div className="mt-8 bg-[#1C202A] border border-[#292E39] rounded-xl p-5 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-white font-headline">
                      Connected 5-Tool YouTube Workflow
                    </h3>
                    <span className="text-xs text-[#A1A7B3]">
                      Use tools standalone or chain them end to end
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Link
                      to="/tools/transcript-generator/"
                      className="px-3 py-1.5 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white hover:border-[#2878FF] hover:text-[#568DFF] transition-colors"
                    >
                      1. Transcript Generator
                    </Link>
                    <span className="text-[#A1A7B3]" aria-hidden="true">→</span>
                    <Link
                      to="/tools/transcript-summarizer/"
                      className="px-3 py-1.5 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white hover:border-[#2878FF] hover:text-[#568DFF] transition-colors"
                    >
                      2. Transcript Summarizer
                    </Link>
                    <span className="text-[#A1A7B3]" aria-hidden="true">→</span>
                    <Link
                      to="/tools/title-description-generator/"
                      className="px-3 py-1.5 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white hover:border-[#2878FF] hover:text-[#568DFF] transition-colors"
                    >
                      3. Title &amp; Description Generator
                    </Link>
                    <span className="text-[#A1A7B3]" aria-hidden="true">→</span>
                    <Link
                      to="/tools/tags-extractor/"
                      className="px-3 py-1.5 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white hover:border-[#2878FF] hover:text-[#568DFF] transition-colors"
                    >
                      4. Tags Extractor &amp; Generator
                    </Link>
                    <span className="text-[#A1A7B3]" aria-hidden="true">→</span>
                    <Link
                      to="/tools/thumbnail-downloader/"
                      className="px-3 py-1.5 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white hover:border-[#2878FF] hover:text-[#568DFF] transition-colors"
                    >
                      5. Thumbnail Downloader
                    </Link>
                  </div>
                </div>
              </div>
            </section>

            {/* Why Creators Use VidForge Grid */}
            <section className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-6">
              <div className="flex flex-col gap-1 mb-8">
                <span className="font-mono text-xs text-[#568DFF] uppercase tracking-wider">
                  03 / Built for Creators
                </span>
                <h2 className="text-2xl sm:text-3xl font-bold text-white font-headline">
                  Why creators use VidForge
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 flex items-start gap-3.5">
                  <span className="w-9 h-9 rounded-lg bg-[#0D2B20] text-[#25C685] flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[20px]">check_circle</span>
                  </span>
                  <div className="flex flex-col gap-1">
                    <h3 className="text-sm font-bold text-white">Free core suite</h3>
                    <p className="text-xs text-[#A1A7B3]">
                      Essential YouTube utilities available without paywalls or trial limits.
                    </p>
                  </div>
                </div>

                <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 flex items-start gap-3.5">
                  <span className="w-9 h-9 rounded-lg bg-[#001945] text-[#568DFF] flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[20px]">bolt</span>
                  </span>
                  <div className="flex flex-col gap-1">
                    <h3 className="text-sm font-bold text-white">Fast browser results</h3>
                    <p className="text-xs text-[#A1A7B3]">
                      Lightweight pages built to load quickly on mobile and desktop connections.
                    </p>
                  </div>
                </div>

                <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 flex items-start gap-3.5">
                  <span className="w-9 h-9 rounded-lg bg-[#410004] text-[#FF4545] flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[20px]">no_accounts</span>
                  </span>
                  <div className="flex flex-col gap-1">
                    <h3 className="text-sm font-bold text-white">No mandatory account</h3>
                    <p className="text-xs text-[#A1A7B3]">
                      Start using any tool immediately without registration or password management.
                    </p>
                  </div>
                </div>

                <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 flex items-start gap-3.5">
                  <span className="w-9 h-9 rounded-lg bg-[#001945] text-[#568DFF] flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[20px]">smartphone</span>
                  </span>
                  <div className="flex flex-col gap-1">
                    <h3 className="text-sm font-bold text-white">Mobile-first experience</h3>
                    <p className="text-xs text-[#A1A7B3]">
                      Comfortable 44px touch targets designed for creators working on phones.
                    </p>
                  </div>
                </div>

                <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 flex items-start gap-3.5">
                  <span className="w-9 h-9 rounded-lg bg-[#0D2B20] text-[#25C685] flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[20px]">tune</span>
                  </span>
                  <div className="flex flex-col gap-1">
                    <h3 className="text-sm font-bold text-white">Distraction-free interface</h3>
                    <p className="text-xs text-[#A1A7B3]">
                      Clean obsidian dark mode with zero intrusive popups or deceptive ad buttons.
                    </p>
                  </div>
                </div>

                <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 flex items-start gap-3.5">
                  <span className="w-9 h-9 rounded-lg bg-[#410004] text-[#FF4545] flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[20px]">sync_alt</span>
                  </span>
                  <div className="flex flex-col gap-1">
                    <h3 className="text-sm font-bold text-white">Connected workflows</h3>
                    <p className="text-xs text-[#A1A7B3]">
                      Move smoothly from transcript extraction directly into summarization and title generation.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* Quick Answers / FAQ Preview */}
            <section className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 pb-8">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
                <div className="flex flex-col gap-1">
                  <span className="font-mono text-xs text-[#568DFF] uppercase tracking-wider">
                    04 / Quick Answers
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-bold text-white font-headline">
                    Common Creator Questions
                  </h2>
                </div>
                <div className="flex items-center gap-4 text-xs sm:text-sm font-semibold">
                  <Link
                    to="/help/"
                    className="text-[#568DFF] hover:text-white transition-colors"
                  >
                    View all FAQs →
                  </Link>
                  <Link
                    to="/about/"
                    className="text-[#A1A7B3] hover:text-white transition-colors"
                  >
                    About VidForge
                  </Link>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {[VIDFORGE_FAQS[0], VIDFORGE_FAQS[2], VIDFORGE_FAQS[3]].map((faq) => (
                  <article
                    key={faq.q}
                    className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 flex flex-col justify-between gap-3"
                  >
                    <div className="flex flex-col gap-2">
                      <h3 className="text-sm font-bold text-white leading-snug">
                        {faq.q}
                      </h3>
                      <p className="text-xs text-[#A1A7B3] leading-relaxed">
                        {faq.a}
                      </p>
                    </div>
                    {faq.toolPath && faq.toolLabel && (
                      <Link
                        to={faq.toolPath}
                        className="text-xs font-semibold text-[#568DFF] hover:text-white transition-colors w-fit"
                      >
                        {faq.toolLabel} →
                      </Link>
                    )}
                  </article>
                ))}
              </div>
            </section>
    </div>
  );

  if (isAdminRoute) {
    return (
      <div className="min-h-screen bg-[#09090b] text-zinc-100">
        <SeoHead />
        <React.Suspense
          fallback={
            <div className="flex min-h-screen items-center justify-center bg-[#09090b] text-sm text-zinc-400">
              Loading VidForge Growth Admin...
            </div>
          }
        >
          <Routes>
            <Route path="/admin/*" element={<AdminApp />} />
          </Routes>
        </React.Suspense>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#0B0D12] text-white">
      <SeoHead />
      <GoogleAnalytics />
      {/* Universal Dark Navbar */}
      <Header
        onOpenSearch={() => setSearchModalOpen(true)}
        favoritesCount={favorites.length}
      />

      {/* Top PWA Status Bars (Offline + Update Ready) & Install Banner */}
      <PWAStatusBars />
      <PWAInstallBanner />

      {/* Main Body Routing */}
      <main className="flex-1 flex flex-col">
        <Routes>
          <Route path="/" element={homeElement} />

          <Route
            path="/tools"
            element={
              <AllToolsPage
                favorites={favorites}
                onToggleFavorite={toggleFavorite}
              />
            }
          />

          <Route
            path="/tools/transcript-generator"
            element={
              <TranscriptGenerator
                initialUrl={sharedUrl}
                onSendToSummarizer={handleSendToSummarizer}
                isFavorite={favorites.includes('transcript-generator')}
                onToggleFavorite={() => toggleFavorite('transcript-generator')}
              />
            }
          />

          <Route
            path="/tools/thumbnail-downloader"
            element={
              <ThumbnailDownloader
                initialUrl={sharedUrl}
                isFavorite={favorites.includes('thumbnail-downloader')}
                onToggleFavorite={() => toggleFavorite('thumbnail-downloader')}
              />
            }
          />

          <Route
            path="/tools/tags-extractor"
            element={
              <TagsExtractorGenerator
                initialUrl={sharedUrl}
                isFavorite={favorites.includes('tags-extractor')}
                onToggleFavorite={() => toggleFavorite('tags-extractor')}
              />
            }
          />

          <Route
            path="/tools/title-description-generator"
            element={
              <TitleDescriptionGenerator
                isFavorite={favorites.includes('title-description')}
                onToggleFavorite={() => toggleFavorite('title-description')}
              />
            }
          />

          <Route
            path="/tools/title-description"
            element={<Navigate to="/tools/title-description-generator/" replace />}
          />

          <Route
            path="/tools/transcript-summarizer"
            element={
              <TranscriptSummarizer
                initialTranscript={sharedTranscript}
                initialUrl={sharedTranscriptVersion > 0 ? sharedHandoverUrl : ''}
                handoverVersion={sharedTranscriptVersion}
                isFavorite={favorites.includes('transcript-summarizer')}
                onToggleFavorite={() => toggleFavorite('transcript-summarizer')}
              />
            }
          />

          <Route path="/blog" element={<BlogIndexPage />} />
          <Route path="/blog/category/:slug" element={<BlogTaxonomyPage mode="category" />} />
          <Route path="/blog/tag/:slug" element={<BlogTaxonomyPage mode="tag" />} />
          <Route path="/authors/:slug" element={<BlogTaxonomyPage mode="author" />} />
          <Route path="/blog/:slug" element={<BlogArticlePage />} />

          <Route path="/search" element={<SearchResultsPage />} />

          <Route path="/about" element={<AboutPage />} />

          <Route path="/help" element={<HelpFaqPage />} />

          <Route
            path="/privacy"
            element={
              <PrivacyLegalPage
                onClearAllLocalData={handleClearAllLocalData}
              />
            }
          />

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>

      {/* Footer */}
      <Footer />

      {/* Global Interactive Search Modal ("/" shortcut) */}
      <SearchModal
        isOpen={searchModalOpen}
        onClose={() => setSearchModalOpen(false)}
        onSelectTool={(toolId) => logRecentTool(toolId)}
      />
    </div>
  );
};

export default App;
