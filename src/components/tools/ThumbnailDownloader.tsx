import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ViewState } from '../../types/index.ts';
import { extractYouTubeId, getThumbnailUrls, downloadImage } from '../../utils/youtube.ts';
import {
  formatBytes,
  VerifiedThumbnail,
  verifyAllThumbnails,
} from '../../utils/thumbnail.ts';
import { THUMBNAIL_DOWNLOADER_FAQS } from '../../data/faqs.ts';
import { ToolFaqList } from './ToolFaqList.tsx';

interface ThumbnailDownloaderProps {
  initialUrl?: string;
  onNavigate?: (view: ViewState) => void;
  isFavorite: boolean;
  onToggleFavorite: () => void;
}

export const ThumbnailDownloader: React.FC<ThumbnailDownloaderProps> = ({
  initialUrl = '',
  isFavorite,
  onToggleFavorite,
}) => {
  const initialId = extractYouTubeId(initialUrl) || '';
  const [videoUrl, setVideoUrl] = useState(initialUrl);
  const [currentId, setCurrentId] = useState<string>(initialId);
  const [copiedLink, setCopiedLink] = useState(false);
  const [selectedRes, setSelectedRes] = useState<string>('maxres');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [fetchNonce, setFetchNonce] = useState(0);
  const verificationRunId = useRef(0);

  const [verifiedThumbnails, setVerifiedThumbnails] = useState<VerifiedThumbnail[]>([]);

  // Verify every supported resolution only after a genuine video ID is provided
  useEffect(() => {
    if (!currentId) {
      setIsVerifying(false);
      setVerifiedThumbnails([]);
      return;
    }

    const runId = ++verificationRunId.current;
    const baseOptions = getThumbnailUrls(currentId);

    setIsVerifying(true);
    setDownloadError(null);
    setCopiedLink(false);
    setVerifiedThumbnails(
      baseOptions.map((opt) => ({
        ...opt,
        status: 'checking',
        actualWidth: null,
        actualHeight: null,
        fileSizeBytes: null,
        isPlaceholder: false,
        reason: null,
      }))
    );

    void verifyAllThumbnails(baseOptions).then((results) => {
      if (runId !== verificationRunId.current) return;
      setVerifiedThumbnails(results);
      setIsVerifying(false);

      // Select the highest genuinely available resolution automatically
      const firstAvailable = results.find((r) => r.status === 'available');
      if (firstAvailable) {
        setSelectedRes((prev) => {
          const prevEntry = results.find((r) => r.key === prev);
          return prevEntry?.status === 'available' ? prev : firstAvailable.key;
        });
      }
    });
  }, [currentId, fetchNonce]);

  const activeThumbnail = useMemo(
    () =>
      verifiedThumbnails.find((r) => r.key === selectedRes) || verifiedThumbnails[0] || null,
    [verifiedThumbnails, selectedRes]
  );

  const availableCount = useMemo(
    () => verifiedThumbnails.filter((r) => r.status === 'available').length,
    [verifiedThumbnails]
  );

  const unavailableLabels = useMemo(
    () =>
      verifiedThumbnails
        .filter((r) => r.status === 'unavailable')
        .map((r) => r.key.toUpperCase()),
    [verifiedThumbnails]
  );

  const highestAvailable = useMemo(
    () => verifiedThumbnails.find((r) => r.status === 'available') || null,
    [verifiedThumbnails]
  );

  const handleFetch = (overrideUrl?: string) => {
    const url = overrideUrl ?? videoUrl;
    setErrorMessage(null);
    setDownloadError(null);
    const id = extractYouTubeId(url);
    if (!id) {
      setErrorMessage(
        'Please enter a valid YouTube URL (watch, youtu.be, shorts, embed, live) or 11-character video ID.'
      );
      return;
    }
    if (id === currentId) {
      setFetchNonce((n) => n + 1);
      return;
    }
    setCurrentId(id);
  };

  const handleClear = () => {
    verificationRunId.current += 1;
    setVideoUrl('');
    setCurrentId('');
    setVerifiedThumbnails([]);
    setIsVerifying(false);
    setErrorMessage(null);
    setDownloadError(null);
    setCopiedLink(false);
  };

  const handlePaste = async () => {
    setErrorMessage(null);
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setVideoUrl(text);
        handleFetch(text);
      }
    } catch {
      setErrorMessage('Clipboard access was blocked. Paste the YouTube URL into the input box.');
    }
  };

  const handleDownload = async (thumb: VerifiedThumbnail) => {
    if (thumb.status !== 'available' || !currentId) return;
    setDownloadError(null);
    setDownloadingKey(thumb.key);
    const result = await downloadImage(
      thumb.url,
      `youtube-thumbnail-${currentId}-${thumb.key}.jpg`
    );
    setDownloadingKey(null);
    if (!result.ok) {
      setDownloadError(result.error);
    }
  };

  const handleCopyLink = async () => {
    if (!activeThumbnail || activeThumbnail.status !== 'available') return;
    try {
      await navigator.clipboard.writeText(activeThumbnail.url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setDownloadError('Unable to copy link automatically. Please copy it manually from your browser.');
    }
  };

  const activeDimsText = activeThumbnail
    ? activeThumbnail.status === 'available' &&
      activeThumbnail.actualWidth &&
      activeThumbnail.actualHeight
      ? `${activeThumbnail.actualWidth} × ${activeThumbnail.actualHeight} px`
      : activeThumbnail.status === 'checking'
        ? 'Checking...'
        : 'Unavailable'
    : 'No video loaded';

  return (
    <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-8 flex flex-col gap-8">
      {/* 1. Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-[#A1A7B3]">
        <Link to="/" className="hover:text-white cursor-pointer transition-colors">
          Home
        </Link>
        <span>/</span>
        <Link to="/tools/" className="hover:text-white cursor-pointer transition-colors">
          YouTube Tools
        </Link>
        <span>/</span>
        <span className="text-white font-medium">Thumbnail Downloader</span>
      </nav>

      {/* 2. Tool Title & Intro */}
      <section className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1.5 max-w-2xl">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-headline">
              YouTube Thumbnail Downloader
            </h1>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#2878FF]/15 text-[#568DFF] border border-[#2878FF]/30 font-medium">
              Verified Resolutions
            </span>
          </div>
          <p className="text-sm sm:text-base text-[#A1A7B3]">
            Verify actual available image dimensions, filter out placeholder responses, and download real YouTube thumbnails (MaxRes, SD, HQ, MQ).
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleFavorite}
          aria-label={isFavorite ? 'Remove from favourites' : 'Save to favourites'}
          className={`inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-lg border font-medium text-xs sm:text-sm whitespace-nowrap transition-colors cursor-pointer ${
            isFavorite
              ? 'bg-[#FFB547]/10 border-[#FFB547] text-[#FFB547]'
              : 'bg-[#1C202A] border-[#292E39] text-[#A1A7B3] hover:text-white hover:border-[#3A4150]'
          }`}
        >
          <span className="material-symbols-outlined text-[18px]">
            {isFavorite ? 'star' : 'star_border'}
          </span>
          <span>{isFavorite ? 'Saved to Favorites' : 'Save Tool'}</span>
        </button>
      </section>

      {/* 3. Main Input Section */}
      <section className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 sm:p-6 flex flex-col gap-4 shadow-lg">
        <label htmlFor="thumb-url" className="text-sm font-semibold text-white">
          YouTube Video URL
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1 flex items-center">
            <span className="material-symbols-outlined text-[20px] text-[#A1A7B3] absolute left-3.5 pointer-events-none">
              link
            </span>
            <input
              id="thumb-url"
              type="url"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleFetch()}
              placeholder="Paste YouTube video link (watch, youtu.be, shorts, embed, live)..."
              className="w-full min-h-[44px] pl-10 pr-28 py-2.5 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white placeholder-[#A1A7B3] text-sm focus:border-[#2878FF] focus:outline-none focus:ring-1 focus:ring-[#2878FF] transition-all"
            />
            <div className="absolute right-2 flex items-center gap-1">
              <button
                type="button"
                onClick={handlePaste}
                className="px-2.5 py-1 rounded bg-[#1C202A] border border-[#292E39] text-[#A1A7B3] hover:text-white text-xs font-medium cursor-pointer"
              >
                Paste
              </button>
              <button
                type="button"
                onClick={handleClear}
                className="px-2.5 py-1 rounded bg-[#1C202A] border border-[#292E39] text-[#A1A7B3] hover:text-white text-xs font-medium cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={isVerifying}
            onClick={() => handleFetch()}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2.5 rounded-lg bg-[#FF4545] hover:bg-[#FF5450] text-[#0B0D12] font-semibold text-sm sm:text-base whitespace-nowrap transition-colors cursor-pointer disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[18px]">image</span>
            <span>{isVerifying ? 'Checking...' : 'Fetch Thumbnail'}</span>
          </button>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-center gap-2 text-[#FF5449] text-xs bg-[#3B1210] border border-[#FF5449]/40 p-3 rounded-lg"
          >
            <span className="material-symbols-outlined text-[16px]">error</span>
            <span>{errorMessage}</span>
          </div>
        )}

        {currentId && !isVerifying && !errorMessage && availableCount === 0 && (
          <div
            role="alert"
            className="flex items-start gap-2 text-[#FF5449] text-xs bg-[#3B1210] border border-[#FF5449]/40 p-3 rounded-lg"
          >
            <span className="material-symbols-outlined text-[16px] shrink-0 pt-0.5">warning</span>
            <span>
              No valid thumbnails were found for video ID <strong className="font-mono">{currentId}</strong>. The video may be private, deleted, or unreachable while offline.
            </span>
          </div>
        )}

        {currentId && !isVerifying && !errorMessage && availableCount > 0 && unavailableLabels.length > 0 && (
          <div className="flex items-start gap-2 text-[#FFB547] text-xs bg-[#2A200E] border border-[#FFB547]/30 p-3 rounded-lg">
            <span className="material-symbols-outlined text-[16px] shrink-0 pt-0.5">info</span>
            <span>
              {unavailableLabels.join(' and ')} {unavailableLabels.length === 1 ? 'is' : 'are'} not available for this video (YouTube did not provide a valid image at that size).
              {highestAvailable && highestAvailable.actualWidth && highestAvailable.actualHeight
                ? ` Highest verified size: ${highestAvailable.key.toUpperCase()} (${highestAvailable.actualWidth} × ${highestAvailable.actualHeight} px).`
                : ''}
            </span>
          </div>
        )}
      </section>

      {/* 4. Results: Large Preview + Resolution Options */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Large Preview */}
        <div className="lg:col-span-2 bg-[#1C202A] border border-[#292E39] rounded-xl p-5 sm:p-6 flex flex-col gap-4 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base sm:text-lg font-semibold text-white">
              Thumbnail Preview
            </h2>
            <span
              className={`font-mono text-xs px-3 py-1 rounded-full border tabular-nums ${
                activeThumbnail?.status === 'available'
                  ? 'text-[#25C685] bg-[#0D2B20] border-[#25C685]/30'
                  : activeThumbnail?.status === 'checking'
                    ? 'text-[#568DFF] bg-[#001945] border-[#2878FF]/30'
                    : 'text-[#A1A7B3] bg-[#0B0D12] border-[#292E39]'
              }`}
            >
              {activeThumbnail
                ? `${activeDimsText} (${activeThumbnail.key.toUpperCase()})`
                : activeDimsText}
            </span>
          </div>

          <div className="relative w-full aspect-video bg-[#0B0D12] rounded-lg overflow-hidden border border-[#292E39] flex items-center justify-center group">
            {!currentId || !activeThumbnail ? (
              <div className="flex flex-col items-center gap-2 text-[#A1A7B3] text-sm px-6 text-center max-w-md">
                <span className="material-symbols-outlined text-[34px] text-[#568DFF]/60">
                  image
                </span>
                <p className="text-white font-semibold">No video loaded yet</p>
                <p className="text-xs text-[#A1A7B3]">
                  Paste a public YouTube video URL above and click <strong className="text-white">Fetch Thumbnail</strong> to verify and preview available sizes.
                </p>
              </div>
            ) : activeThumbnail.status === 'checking' ? (
              <div className="flex flex-col items-center gap-2 text-[#A1A7B3] text-sm px-4 text-center">
                <span className="material-symbols-outlined text-[28px] text-[#568DFF]">
                  hourglass_top
                </span>
                <span>Verifying actual YouTube thumbnail dimensions...</span>
              </div>
            ) : activeThumbnail.status === 'available' ? (
              <img
                src={activeThumbnail.url}
                alt={`Verified YouTube video thumbnail (${activeThumbnail.actualWidth}x${activeThumbnail.actualHeight}) for ${currentId}`}
                className="w-full h-full object-contain transition-transform duration-300 group-hover:scale-[1.01]"
              />
            ) : (
              <div className="flex flex-col items-center gap-2 text-[#A1A7B3] text-sm px-6 text-center max-w-md">
                <span className="material-symbols-outlined text-[32px] text-[#FFB547]">
                  broken_image
                </span>
                <p className="text-white font-semibold">
                  {activeThumbnail.label} is not available
                </p>
                <p className="text-xs text-[#A1A7B3]">
                  {activeThumbnail.reason || 'YouTube did not provide a valid thumbnail at this resolution.'}
                </p>
              </div>
            )}

            {currentId && (
              <div className="absolute bottom-3 right-3 px-2 py-1 rounded bg-black/80 text-[11px] font-mono text-white backdrop-blur-xs border border-white/10">
                ID: {currentId}
              </div>
            )}
          </div>

          {downloadError && (
            <div
              role="alert"
              className="flex items-center gap-2 text-[#FF5449] text-xs bg-[#3B1210] border border-[#FF5449]/40 p-2.5 rounded-lg"
            >
              <span className="material-symbols-outlined text-[15px]">error</span>
              <span>{downloadError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A1A7B3] pt-1">
            <span>
              {activeThumbnail?.status === 'available' && activeThumbnail.fileSizeBytes
                ? `Verified file size: ${formatBytes(activeThumbnail.fileSizeBytes)} · Direct JPEG download`
                : 'Select an available resolution to preview and download'}
            </span>
            <button
              type="button"
              disabled={!activeThumbnail || activeThumbnail.status !== 'available' || downloadingKey !== null}
              onClick={() => activeThumbnail && void handleDownload(activeThumbnail)}
              className="text-[#2878FF] hover:text-[#568DFF] font-semibold cursor-pointer flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <span className="material-symbols-outlined text-[16px]">file_download</span>
              <span>
                {activeThumbnail
                  ? downloadingKey === activeThumbnail.key
                    ? 'Saving...'
                    : `Direct Save (${activeThumbnail.key.toUpperCase()})`
                  : 'Direct Save'}
              </span>
            </button>
          </div>
        </div>

        {/* Resolutions Sidebar */}
        <div className="bg-[#1C202A] border border-[#292E39] rounded-xl p-5 flex flex-col gap-4 shadow-xl">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white">Available Resolutions</h2>
            <span className="font-mono text-[11px] text-[#A1A7B3]">
              {!currentId
                ? '0 verified'
                : isVerifying
                  ? 'Checking...'
                  : `${availableCount}/${verifiedThumbnails.length} real`}
            </span>
          </div>

          {!currentId ? (
            <div className="bg-[#0B0D12] border border-[#292E39] rounded-lg p-4 text-xs text-[#A1A7B3] leading-relaxed">
              Verified resolution options (MaxRes, SD, HQ, MQ) will appear here after you enter a YouTube URL and fetch its thumbnails.
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {verifiedThumbnails.map((res) => {
                const isSelected = selectedRes === res.key;
                const isAvailable = res.status === 'available';
                const isChecking = res.status === 'checking';

                return (
                  <div
                    key={res.key}
                    onClick={() => setSelectedRes(res.key)}
                    className={`bg-[#0B0D12] border rounded-lg p-3.5 flex items-center justify-between gap-2 transition-all cursor-pointer ${
                      isSelected
                        ? isAvailable
                          ? 'border-[#2878FF] bg-[#001945]/30'
                          : 'border-[#FFB547]/60 bg-[#2A200E]/30'
                        : isAvailable
                          ? 'border-[#292E39] hover:border-[#3A4150]'
                          : 'border-[#292E39]/60 opacity-75'
                    }`}
                  >
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-semibold truncate ${
                          isSelected && isAvailable
                            ? 'text-[#568DFF]'
                            : isAvailable
                              ? 'text-white'
                              : 'text-[#A1A7B3]'
                        }`}
                      >
                        {res.label}
                      </p>
                      <p className="font-mono text-xs text-[#A1A7B3] tabular-nums">
                        {isChecking
                          ? 'Verifying dimensions...'
                          : isAvailable && res.actualWidth && res.actualHeight
                            ? `${res.actualWidth} × ${res.actualHeight} px${res.fileSizeBytes ? ` · ${formatBytes(res.fileSizeBytes)}` : ''}`
                            : res.isPlaceholder
                              ? 'Unavailable (placeholder detected)'
                              : 'Unavailable'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!isAvailable || downloadingKey !== null}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDownload(res);
                      }}
                      className={`px-3 py-1.5 rounded-lg font-semibold text-xs whitespace-nowrap transition-colors shrink-0 ${
                        isAvailable
                          ? 'bg-[#FF4545] hover:bg-[#FF5450] text-[#0B0D12] cursor-pointer disabled:opacity-60'
                          : 'bg-[#1C202A] border border-[#292E39] text-[#A1A7B3]/60 cursor-not-allowed'
                      }`}
                    >
                      {isChecking
                        ? '...'
                        : isAvailable
                          ? downloadingKey === res.key
                            ? 'Saving...'
                            : 'Download'
                          : 'N/A'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <button
            type="button"
            disabled={!activeThumbnail || activeThumbnail.status !== 'available'}
            onClick={handleCopyLink}
            className={`w-full min-h-[44px] rounded-lg border font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-all cursor-pointer mt-1 disabled:opacity-40 disabled:cursor-not-allowed ${
              copiedLink
                ? 'bg-[#0D2B20] border-[#25C685] text-[#25C685]'
                : 'bg-[#2878FF] hover:bg-[#568DFF] text-[#0B0D12] border-transparent'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">
              {copiedLink ? 'check' : 'link'}
            </span>
            <span>{copiedLink ? 'Image Link Copied!' : 'Copy Direct Image Link'}</span>
          </button>
        </div>
      </section>

      {/* 5. Explanatory Guide, Resolution Details & Workflow */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-[#292E39]">
        <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3">
          <h2 className="text-base font-semibold text-white">About verified thumbnail availability</h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            Not every YouTube video has a 1280×720 (MaxRes) or 640×480 (SD) thumbnail. When a size does not exist, YouTube often serves a 120×90 placeholder image instead. VidForge verifies each JPEG&apos;s real dimensions and byte size before enabling downloads so you never save a fake placeholder labeled as HD.
          </p>
          <p className="text-xs text-[#A1A7B3] leading-relaxed">
            Supports standard <span className="font-mono text-white">watch</span>, <span className="font-mono text-white">youtu.be</span>, <span className="font-mono text-white">shorts</span>, <span className="font-mono text-white">embed</span>, <span className="font-mono text-white">live</span> URLs, or bare 11-character video IDs. Review our{' '}
            <Link to="/privacy/" className="text-[#568DFF] hover:underline">
              responsible usage notice
            </Link>
            .
          </p>
        </div>

        <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3">
          <h2 className="text-base font-semibold text-white">YouTube thumbnail size reference</h2>
          <ul className="flex flex-col gap-2 text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            <li><strong className="text-white">MaxRes (1280×720):</strong> Highest resolution available for HD custom thumbnails.</li>
            <li><strong className="text-white">SD (640×480):</strong> Standard Definition 4:3 asset when uploaded or generated.</li>
            <li><strong className="text-white">HQ (480×360) &amp; MQ (320×180):</strong> Reliable fallbacks when MaxRes or SD is absent.</li>
          </ul>
        </div>
      </section>

      <section className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-sm sm:text-base font-semibold text-white">Package the Rest of Your Video</h2>
          <p className="text-xs text-[#A1A7B3]">
            Pair your thumbnail research with optimized titles, descriptions, and public tag insights.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold">
          <Link
            to="/tools/title-description-generator/"
            className="px-3.5 py-2 rounded-lg bg-[#1C202A] border border-[#292E39] hover:border-[#2878FF] text-white transition-colors"
          >
            Title &amp; Description →
          </Link>
          <Link
            to="/tools/tags-extractor/"
            className="px-3.5 py-2 rounded-lg bg-[#1C202A] border border-[#292E39] hover:border-[#2878FF] text-white transition-colors"
          >
            Tags Extractor →
          </Link>
          <Link
            to="/tools/transcript-generator/"
            className="px-3.5 py-2 rounded-lg bg-[#1C202A] border border-[#292E39] hover:border-[#2878FF] text-white transition-colors"
          >
            Transcript Generator →
          </Link>
        </div>
      </section>

      <ToolFaqList
        heading="YouTube Thumbnail Downloader FAQs"
        faqs={THUMBNAIL_DOWNLOADER_FAQS}
      />
    </div>
  );
};
