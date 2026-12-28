import React, { useState } from 'react';
import { BrandLogo } from './BrandLogo.tsx';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

/**
 * Compact, top-positioned PWA install bar placed in normal document flow
 * directly beneath the sticky header so it stays visible without obscuring
 * navigation, dropdowns, or tool inputs on desktop or Android screens.
 */
export const PWAInstallBanner: React.FC = () => {
  const {
    isStandalone,
    isDismissed,
    isInstalled,
    canPromptInstall,
    isIOSSafari,
    promptInstall,
    dismiss,
  } = usePWAInstall();

  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [promptError, setPromptError] = useState(false);

  // Never show when already installed as a standalone app or explicitly dismissed
  if (isStandalone || isDismissed) return null;

  const handleInstallClick = async () => {
    setPromptError(false);
    const result = await promptInstall();
    if (result === 'unavailable') {
      setPromptError(true);
    }
  };

  if (isInstalled) {
    return (
      <aside
        aria-label="VidForge app installed"
        className="w-full bg-[#0D2B20] border-b border-[#25C685]/40 text-white"
      >
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm">
          <div className="flex items-center gap-2 text-[#25C685] font-semibold min-w-0">
            <span className="material-symbols-outlined text-[18px] shrink-0">check_circle</span>
            <span className="leading-snug">VidForge has been installed to your device.</span>
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss installed notice"
            className="text-[#A1A7B3] hover:text-white p-1 rounded cursor-pointer shrink-0 inline-flex items-center justify-center"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Install VidForge app"
      className="w-full bg-[#171A22] border-b border-[#292E39] overflow-x-clip"
    >
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-2.5 flex flex-col gap-2">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2.5 md:gap-4">
          {/* Icon + text row (full width on mobile with top-right close button) */}
          <div className="flex items-start md:items-center gap-2.5 md:gap-3 min-w-0 md:flex-1">
            <div className="w-8 h-8 rounded-lg bg-[#0B0D12] border border-[#292E39] flex items-center justify-center shrink-0 mt-0.5 md:mt-0">
              <BrandLogo showText={false} size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs sm:text-sm font-semibold text-white leading-snug">
                Install VidForge for quick app access
              </p>
              <p className="text-[11px] sm:text-xs text-[#A1A7B3] leading-snug mt-0.5">
                {canPromptInstall
                  ? 'Launch from your home screen or desktop. App shell loads fast; online tools require internet.'
                  : isIOSSafari
                    ? 'Add VidForge to your iPhone or iPad Home Screen via Safari Share.'
                    : promptError
                      ? 'Browser install prompt is unavailable. Use your browser menu to install or bookmark.'
                      : 'Install from your browser menu (Add to Home Screen or Install app) for quick access.'}
              </p>
            </div>
            <button
              type="button"
              onClick={dismiss}
              aria-label="Dismiss install banner"
              className="md:hidden w-8 h-8 -mr-1.5 -mt-0.5 inline-flex items-center justify-center rounded-lg text-[#A1A7B3] hover:text-white hover:bg-[#1C202A] transition-colors cursor-pointer shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

          {/* Action buttons row (aligned under text on mobile; inline right on md+) */}
          <div className="flex items-center gap-2 pl-[42px] md:pl-0 shrink-0">
            {canPromptInstall && (
              <button
                type="button"
                onClick={handleInstallClick}
                className="min-h-[34px] px-3 py-1.5 rounded-lg bg-[#2878FF] hover:bg-[#568DFF] text-[#0B0D12] font-semibold text-xs transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-[15px] shrink-0">install_mobile</span>
                <span>Install App</span>
              </button>
            )}

            {!canPromptInstall && isIOSSafari && (
              <button
                type="button"
                onClick={() => setShowIOSGuide((prev) => !prev)}
                aria-expanded={showIOSGuide}
                className="min-h-[34px] px-3 py-1.5 rounded-lg bg-[#2878FF] hover:bg-[#568DFF] text-[#0B0D12] font-semibold text-xs transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-[15px] shrink-0">ios_share</span>
                <span>{showIOSGuide ? 'Hide steps' : 'How to Install'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={dismiss}
              className="min-h-[34px] px-2.5 py-1.5 rounded-lg bg-[#1C202A] border border-[#292E39] text-[#A1A7B3] hover:text-white font-medium text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Not now
            </button>

            <button
              type="button"
              onClick={dismiss}
              aria-label="Dismiss install banner"
              className="hidden md:inline-flex w-8 h-8 items-center justify-center rounded-lg text-[#A1A7B3] hover:text-white hover:bg-[#1C202A] transition-colors cursor-pointer shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>
        </div>

        {showIOSGuide && isIOSSafari && (
          <div className="rounded-lg bg-[#0B0D12] border border-[#292E39] px-3 py-2 text-xs text-[#A1A7B3] flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="text-white font-semibold">Safari steps:</span>
            <span className="inline-flex items-center gap-1">
              <strong className="text-white">1.</strong> Tap the{' '}
              <span className="material-symbols-outlined text-[14px] text-[#568DFF]">ios_share</span>{' '}
              <strong className="text-white">Share</strong> button
            </span>
            <span className="inline-flex items-center gap-1">
              <strong className="text-white">2.</strong> Scroll and choose{' '}
              <strong className="text-white">Add to Home Screen</strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <strong className="text-white">3.</strong> Tap <strong className="text-white">Add</strong>
            </span>
          </div>
        )}
      </div>
    </aside>
  );
};
