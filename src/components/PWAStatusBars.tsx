import React from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';
import { useServiceWorkerUpdate } from '../hooks/useServiceWorkerUpdate.ts';

/**
 * Compact top-positioned status bars for offline awareness and safe
 * user-controlled service worker updates. Placed above main content so
 * they never overlap tool inputs or force-reload mid-session.
 */
export const PWAStatusBars: React.FC = () => {
  const isOnline = useOnlineStatus();
  const { updateAvailable, updateDismissed, isUpdating, applyUpdate, dismissUpdate } =
    useServiceWorkerUpdate();

  const showOfflineBar = !isOnline;
  const showUpdateBar = updateAvailable && !updateDismissed;

  if (!showOfflineBar && !showUpdateBar) return null;

  return (
    <div className="w-full flex flex-col">
      {showOfflineBar && (
        <div
          role="status"
          aria-live="polite"
          className="w-full bg-[#2A200D] border-b border-[#FFB547]/40 text-white"
        >
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-2 flex items-start sm:items-center gap-2.5 text-xs">
            <span className="material-symbols-outlined text-[18px] text-[#FFB547] shrink-0 mt-0.5 sm:mt-0">
              cloud_off
            </span>
            <p className="leading-snug text-[#F4D59B]">
              <strong className="text-white font-semibold">You&apos;re offline.</strong> Cached navigation
              and saved shortcuts still work, but YouTube transcript retrieval, AI summarization, AI
              generation, YouTube metadata, and thumbnail verification require an internet connection.
            </p>
          </div>
        </div>
      )}

      {showUpdateBar && (
        <div
          role="status"
          aria-live="polite"
          className="w-full bg-[#0C2147] border-b border-[#2878FF]/50 text-white"
        >
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className="material-symbols-outlined text-[18px] text-[#568DFF] shrink-0">
                system_update
              </span>
              <p className="leading-snug">
                <strong className="font-semibold text-white">A new version of VidForge is ready.</strong>{' '}
                <span className="text-[#C8D7F5]">Update when you&apos;ve finished your current edits.</span>
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0 ml-auto">
              <button
                type="button"
                onClick={applyUpdate}
                disabled={isUpdating}
                className="min-h-[32px] px-3 py-1 rounded-lg bg-[#2878FF] hover:bg-[#568DFF] disabled:opacity-60 text-[#0B0D12] font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap"
              >
                {isUpdating ? 'Updating…' : 'Update now'}
              </button>
              <button
                type="button"
                onClick={dismissUpdate}
                disabled={isUpdating}
                className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#171A22] border border-[#292E39] text-[#C8D7F5] hover:text-white font-medium text-xs transition-colors cursor-pointer whitespace-nowrap"
              >
                Later
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
