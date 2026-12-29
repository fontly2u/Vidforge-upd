import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ViewState } from '../../types/index.ts';
import { sanitizeUserFacingError } from '../../utils/sanitizeMessage.ts';
import { TAGS_EXTRACTOR_FAQS } from '../../data/faqs.ts';
import { ToolFaqList } from './ToolFaqList.tsx';

interface VideoMetadataResponse {
  videoId: string;
  title: string;
  channelTitle: string;
  description: string;
  publishedAt: string | null;
  thumbnails: {
    default?: string;
    medium?: string;
    high?: string;
    standard?: string;
    maxres?: string;
  };
  tags: string[];
  tagsAvailable: boolean;
}

interface ApiErrorResponse {
  error?: {
    code?: string;
    message?: string;
  };
}

interface GeneratedTagsResponse {
  tags: string[];
  categories: {
    primary: string[];
    supporting: string[];
    longTail: string[];
  };
  strategy: string;
  totalChars: number;
  provider: 'gemini' | 'groq';
  model: string;
  fallbackUsed: boolean;
}

interface TagsExtractorGeneratorProps {
  initialUrl?: string;
  onNavigate?: (view: ViewState) => void;
  isFavorite: boolean;
  onToggleFavorite: () => void;
}

export const TagsExtractorGenerator: React.FC<TagsExtractorGeneratorProps> = ({
  initialUrl = '',
  isFavorite,
  onToggleFavorite,
}) => {
  // Mode A: Extract State
  const [extractUrl, setExtractUrl] = useState(initialUrl);
  const [extractedTags, setExtractedTags] = useState<string[]>([]);
  const [videoMetadata, setVideoMetadata] = useState<VideoMetadataResponse | null>(null);
  const [showFullDescription, setShowFullDescription] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [copiedExtract, setCopiedExtract] = useState(false);
  const [copiedPill, setCopiedPill] = useState<string | null>(null);

  // Mode B: Generate State
  const [topic, setTopic] = useState('');
  const [optionalTitle, setOptionalTitle] = useState('');
  const [suggestedTags, setSuggestedTags] = useState<string[]>([]);
  const [tagResult, setTagResult] = useState<GeneratedTagsResponse | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [copiedGenerated, setCopiedGenerated] = useState(false);

  const handleExtract = async () => {
    const trimmed = extractUrl.trim();
    if (!trimmed) {
      setVideoMetadata(null);
      setExtractedTags([]);
      setShowFullDescription(false);
      setExtractError('Please enter a YouTube video URL or 11-character video ID.');
      return;
    }

    setIsExtracting(true);
    setExtractError(null);
    setCopiedExtract(false);

    try {
      const response = await fetch(
        `/api/youtube-metadata?url=${encodeURIComponent(trimmed)}`,
        {
          method: 'GET',
          headers: { Accept: 'application/json' },
        }
      );

      let payload: VideoMetadataResponse & ApiErrorResponse;
      try {
        payload = (await response.json()) as VideoMetadataResponse & ApiErrorResponse;
      } catch {
        setVideoMetadata(null);
        setExtractedTags([]);
        setShowFullDescription(false);
        setExtractError('Received an unexpected response from the server. Please try again.');
        return;
      }

      if (!response.ok) {
        setVideoMetadata(null);
        setExtractedTags([]);
        setShowFullDescription(false);
        setExtractError(
          sanitizeUserFacingError(
            payload?.error?.message || 'Unable to fetch video metadata from YouTube right now.'
          )
        );
        return;
      }

      setVideoMetadata(payload);
      setExtractedTags(Array.isArray(payload.tags) ? payload.tags : []);
      setShowFullDescription(false);
    } catch {
      setVideoMetadata(null);
      setExtractedTags([]);
      setShowFullDescription(false);
      setExtractError('Network error while contacting the server. Check your connection and try again.');
    } finally {
      setIsExtracting(false);
    }
  };

  const handleCopyExtracted = (commaSeparated = true) => {
    const text = commaSeparated ? extractedTags.join(', ') : extractedTags.join('\n');
    navigator.clipboard.writeText(text);
    setCopiedExtract(true);
    setTimeout(() => setCopiedExtract(false), 2000);
  };

  const handleGenerateTags = async (regenerate = false) => {
    if (isGenerating) return;

    const cleanTopic = topic.trim();
    const cleanTitle = optionalTitle.trim();

    if (cleanTopic.length < 3) {
      setGenerateError('Please enter a video topic of at least 3 characters.');
      return;
    }

    setIsGenerating(true);
    setGenerateError(null);
    setCopiedGenerated(false);

    try {
      const response = await fetch('/api/generate-tags', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          topic: cleanTopic,
          title: cleanTitle,
          regenerate,
          avoidTags: regenerate ? suggestedTags : [],
        }),
      });

      let payload: GeneratedTagsResponse & ApiErrorResponse;
      try {
        payload = (await response.json()) as GeneratedTagsResponse & ApiErrorResponse;
      } catch {
        setGenerateError('Received an unexpected response from the server. Please try again.');
        return;
      }

      if (!response.ok) {
        setGenerateError(
          sanitizeUserFacingError(
            payload?.error?.message || 'Unable to generate tags right now. Please try again.'
          )
        );
        return;
      }

      if (!payload || !Array.isArray(payload.tags) || payload.tags.length === 0) {
        setGenerateError('The server returned an incomplete tag list. Please try again.');
        return;
      }

      setSuggestedTags(payload.tags);
      setTagResult(payload);
    } catch {
      setGenerateError(
        'Network error while contacting the server. Check your connection and try again.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopyGenerated = () => {
    if (suggestedTags.length === 0) return;
    navigator.clipboard.writeText(suggestedTags.join(', '));
    setCopiedGenerated(true);
    setTimeout(() => setCopiedGenerated(false), 2000);
  };

  const copySingleTag = (tag: string) => {
    navigator.clipboard.writeText(tag);
    setCopiedPill(tag);
    setTimeout(() => setCopiedPill(null), 1500);
  };

  return (
    <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-8 flex flex-col gap-8">
      {/* 1. Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-[#A1A7B3]">
        <Link 
          to="/" 
          className="hover:text-white cursor-pointer transition-colors"
        >
          Home
        </Link>
        <span>/</span>
        <Link 
          to="/tools/" 
          className="hover:text-white cursor-pointer transition-colors"
        >
          YouTube Tools
        </Link>
        <span>/</span>
        <span className="text-white font-medium">Tags Extractor &amp; Generator</span>
      </nav>

      {/* 2. Tool Title & Intro */}
      <section className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1.5 max-w-2xl">
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-headline">
              YouTube Tags Extractor &amp; Generator
            </h1>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#FF4545]/15 text-[#FF5450] border border-[#FF4545]/30 font-medium">
              Dual Mode
            </span>
          </div>
          <p className="text-sm sm:text-base text-[#A1A7B3]">
            Switch between extracting existing public video tags and generating new SEO-optimized tag ideas.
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

      {/* 3. Two Clearly Separated Modes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
        {/* MODE A: Extract Tags */}
        <section className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 sm:p-6 flex flex-col gap-5 shadow-xl">
          <div className="flex items-center justify-between border-b border-[#292E39] pb-4">
            <div className="flex items-center gap-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#FF4545]" aria-hidden="true" />
              <h2 className="text-base sm:text-lg font-bold text-white font-headline">
                Mode A: Extract Tags
              </h2>
            </div>
            <span className="text-xs text-[#A1A7B3] bg-[#1C202A] border border-[#292E39] px-2.5 py-1 rounded-full font-medium">
              Public Video Data
            </span>
          </div>

          <label className="flex flex-col gap-2">
            <span className="text-xs font-semibold text-white">YouTube Video URL</span>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={extractUrl}
                onChange={(e) => setExtractUrl(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleExtract()}
                placeholder="https://youtube.com/watch?v=..."
                className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white text-sm focus:border-[#2878FF] focus:outline-none"
              />
              <button
                type="button"
                disabled={isExtracting}
                onClick={handleExtract}
                className="min-h-[44px] px-5 rounded-lg bg-[#FF4545] hover:bg-[#FF5450] text-[#0B0D12] font-semibold text-sm whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
              >
                {isExtracting ? 'Extracting...' : 'Extract'}
              </button>
            </div>
          </label>

          {extractError && (
            <div
              role="alert"
              className="flex items-start gap-2 text-[#FF5449] text-xs bg-[#3B1210] border border-[#FF5449]/40 p-3 rounded-lg"
            >
              <span className="material-symbols-outlined text-[16px] shrink-0 pt-0.5">error</span>
              <span>{extractError}</span>
            </div>
          )}

          {videoMetadata && (
            <div className="bg-[#1C202A] border border-[#292E39] rounded-lg p-3.5 flex flex-col gap-3">
              <div className="flex items-start gap-3">
                {(videoMetadata.thumbnails.medium ||
                  videoMetadata.thumbnails.high ||
                  videoMetadata.thumbnails.default) && (
                  <img
                    src={
                      videoMetadata.thumbnails.medium ||
                      videoMetadata.thumbnails.high ||
                      videoMetadata.thumbnails.default
                    }
                    alt={videoMetadata.title || 'YouTube video thumbnail'}
                    className="w-24 h-[54px] rounded object-cover border border-[#292E39] shrink-0 bg-[#0B0D12]"
                  />
                )}
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <p className="text-xs sm:text-sm font-semibold text-white line-clamp-2 leading-snug">
                    {videoMetadata.title || 'Untitled Video'}
                  </p>
                  <p className="text-[11px] text-[#A1A7B3] truncate">
                    {videoMetadata.channelTitle}
                    <span className="mx-1.5 text-[#292E39]">•</span>
                    <span className="font-mono text-[#568DFF]">{videoMetadata.videoId}</span>
                  </p>
                </div>
              </div>
              {videoMetadata.description && (
                <div className="border-t border-[#292E39] pt-2.5 flex flex-col gap-1">
                  <p
                    className={`text-[11px] text-[#A1A7B3] leading-relaxed whitespace-pre-line ${
                      showFullDescription ? '' : 'line-clamp-3'
                    }`}
                  >
                    {videoMetadata.description}
                  </p>
                  {videoMetadata.description.length > 160 && (
                    <button
                      type="button"
                      onClick={() => setShowFullDescription((prev) => !prev)}
                      className="self-start text-[11px] font-medium text-[#568DFF] hover:text-white cursor-pointer"
                    >
                      {showFullDescription ? 'Show less' : 'Show full description'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="bg-[#1C202A] border border-[#292E39] rounded-lg p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-xs font-semibold text-white">
                Extracted Public Tags ({extractedTags.length})
              </span>
              {extractedTags.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyExtracted(true)}
                    className="text-xs font-medium text-[#568DFF] hover:text-white cursor-pointer transition-colors"
                  >
                    {copiedExtract ? 'Copied Comma-Separated!' : 'Copy for YouTube Studio'}
                  </button>
                </div>
              )}
            </div>

            {isExtracting ? (
              <p className="text-xs text-[#A1A7B3] py-2">
                Fetching public video metadata and tags from YouTube Data API...
              </p>
            ) : extractedTags.length > 0 ? (
              <>
                <div className="flex flex-wrap gap-2 max-h-[220px] overflow-y-auto pt-1">
                  {extractedTags.map((tag, idx) => (
                    <button
                      key={`${tag}-${idx}`}
                      type="button"
                      onClick={() => copySingleTag(tag)}
                      title="Click to copy tag"
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all cursor-pointer ${
                        copiedPill === tag
                          ? 'bg-[#0D2B20] border-[#25C685] text-[#25C685]'
                          : 'bg-[#0B0D12] border-[#292E39] text-white hover:border-[#2878FF]'
                      }`}
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-[#A1A7B3]">
                  Tip: Click any individual tag pill to copy it directly, or click "Copy for YouTube Studio" to paste into video settings.
                </p>
              </>
            ) : videoMetadata && !videoMetadata.tagsAvailable ? (
              <div className="flex items-start gap-2 text-xs text-[#A1A7B3] bg-[#0B0D12] border border-[#292E39] rounded-lg p-3">
                <span className="material-symbols-outlined text-[16px] text-[#FFB547] shrink-0 pt-0.5">
                  info
                </span>
                <span>
                  No public tags are listed for this video. YouTube creators are not required to add tags, so no fabricated tags are shown.
                </span>
              </div>
            ) : (
              <p className="text-xs text-[#A1A7B3] py-1">
                Paste a public YouTube video URL and click <strong className="text-white">Extract</strong> to load live video details and public tags from YouTube.
              </p>
            )}
          </div>
        </section>

        {/* MODE B: Generate Tags */}
        <section className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 sm:p-6 flex flex-col gap-5 shadow-xl">
          <div className="flex items-center justify-between border-b border-[#292E39] pb-4">
            <div className="flex items-center gap-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#2878FF]" aria-hidden="true" />
              <h2 className="text-base sm:text-lg font-bold text-white font-headline">
                Mode B: Generate Tags
              </h2>
            </div>
            <span className="text-xs text-[#568DFF] bg-[#001945] border border-[#2878FF]/30 px-2.5 py-1 rounded-full font-medium">
              AI-Generated Suggestions
            </span>
          </div>

          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-white">Video topic or main focus</span>
              <input
                type="text"
                value={topic}
                maxLength={240}
                onChange={(e) => setTopic(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleGenerateTags(false)}
                placeholder="e.g. 5 essential camera lenses for beginners"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white text-sm focus:border-[#2878FF] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-white">Optional working title</span>
              <input
                type="text"
                value={optionalTitle}
                maxLength={180}
                onChange={(e) => setOptionalTitle(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleGenerateTags(false)}
                placeholder="e.g. Stop Wasting Money on These Lenses"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white placeholder-[#A1A7B3] text-sm focus:border-[#2878FF] focus:outline-none"
              />
            </label>

            {generateError && (
              <div
                role="alert"
                className="flex items-start gap-2 text-[#FF5449] text-xs bg-[#3B1210] border border-[#FF5449]/40 p-3 rounded-lg"
              >
                <span className="material-symbols-outlined text-[16px] shrink-0 pt-0.5">error</span>
                <span>{generateError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={isGenerating}
              onClick={() => handleGenerateTags(false)}
              className="w-full min-h-[44px] rounded-lg bg-[#2878FF] hover:bg-[#568DFF] text-[#0B0D12] font-semibold text-sm transition-colors cursor-pointer mt-1 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isGenerating ? 'Generating Tags...' : 'Generate Optimized Tags'}
            </button>
          </div>

          <div className="bg-[#1C202A] border border-[#292E39] rounded-lg p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-white">
                  Suggested Tags ({suggestedTags.length})
                </span>
              </div>
              {suggestedTags.length > 0 && (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() => handleGenerateTags(true)}
                    className="text-xs text-[#A1A7B3] hover:text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isGenerating ? 'Working...' : 'Regenerate'}
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyGenerated}
                    className="text-xs font-semibold text-[#568DFF] hover:text-white cursor-pointer"
                  >
                    {copiedGenerated ? 'Copied All!' : 'Copy All'}
                  </button>
                </div>
              )}
            </div>

            {isGenerating && suggestedTags.length === 0 ? (
              <p className="text-xs text-[#A1A7B3] py-2">
                Analyzing your topic and search intent to generate relevant YouTube tags...
              </p>
            ) : suggestedTags.length === 0 ? (
              <p className="text-xs text-[#A1A7B3] py-1">
                Enter your video topic and click <strong className="text-white">Generate Optimized Tags</strong> to receive original, topic-specific tag suggestions (separate from Mode A extracted YouTube tags).
              </p>
            ) : (
              <>
                {tagResult?.strategy && (
                  <p className="text-[11px] text-[#D4D8E1] bg-[#0B0D12] border border-[#292E39] rounded-lg px-3 py-2 leading-relaxed">
                    {tagResult.strategy}
                  </p>
                )}

                {tagResult?.categories ? (
                  <div className="flex flex-col gap-3 max-h-[260px] overflow-y-auto pt-1">
                    {(
                      [
                        ['Primary', tagResult.categories.primary],
                        ['Supporting', tagResult.categories.supporting],
                        ['Long-tail', tagResult.categories.longTail],
                      ] as const
                    ).map(([label, groupTags]) =>
                      groupTags.length > 0 ? (
                        <div key={label} className="flex flex-col gap-1.5">
                          <span className="text-[10px] font-mono uppercase tracking-wider text-[#A1A7B3]">
                            {label}
                          </span>
                          <div className="flex flex-wrap gap-2">
                            {groupTags.map((tag, idx) => (
                              <button
                                key={`${label}-${tag}-${idx}`}
                                type="button"
                                onClick={() => copySingleTag(tag)}
                                title="Click to copy tag"
                                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all cursor-pointer ${
                                  copiedPill === tag
                                    ? 'bg-[#0D2B20] border-[#25C685] text-[#25C685]'
                                    : 'bg-[#0B0D12] border-[#292E39] text-white hover:border-[#2878FF]'
                                }`}
                              >
                                #{tag}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2 max-h-[220px] overflow-y-auto pt-1">
                    {suggestedTags.map((tag, idx) => (
                      <button
                        key={`${tag}-${idx}`}
                        type="button"
                        onClick={() => copySingleTag(tag)}
                        title="Click to copy tag"
                        className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all cursor-pointer ${
                          copiedPill === tag
                            ? 'bg-[#0D2B20] border-[#25C685] text-[#25C685]'
                            : 'bg-[#0B0D12] border-[#292E39] text-white hover:border-[#2878FF]'
                        }`}
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 text-[11px] text-[#A1A7B3] pt-1">
                  <span>Formatted for direct pasting into YouTube Studio.</span>
                  {tagResult && (
                    <span className="font-mono shrink-0">{tagResult.totalChars} / 500 chars</span>
                  )}
                </div>
              </>
            )}
          </div>
        </section>
      </div>

      {/* 4. Mode Comparison, Strategy Guide & Workflow */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-[#292E39]">
        <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3">
          <h2 className="text-base font-semibold text-white">
            Mode A vs. Mode B: Extracting &amp; Generating Tags
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            <strong className="text-white">Mode A (Extract)</strong> reads live public metadata—title, channel name, description, and creator tags—using any YouTube URL or 11-character ID. If a creator left tags empty, VidForge states that honestly instead of guessing. <strong className="text-white">Mode B (Generate)</strong> builds categorized Primary, Supporting, and Long-tail tags from your topic, filters generic spam words, and fits YouTube Studio&apos;s 500-character limit.
          </p>
        </div>

        <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3">
          <h2 className="text-base font-semibold text-white">
            How YouTube Tags Fit Your Metadata
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            YouTube primarily uses your video&apos;s title, thumbnail, and description to match viewers, while tags help cover spelling variants and topic context. Combine focused Primary keywords with specific Long-tail search phrases rather than stuffing unrelated trending terms.
          </p>
        </div>
      </section>

      <section className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-sm sm:text-base font-semibold text-white">Complete Your Upload Metadata</h2>
          <p className="text-xs text-[#A1A7B3]">
            Turn your target keywords into clickable titles, grounded descriptions, and verified thumbnails.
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
            to="/tools/thumbnail-downloader/"
            className="px-3.5 py-2 rounded-lg bg-[#1C202A] border border-[#292E39] hover:border-[#2878FF] text-white transition-colors"
          >
            Thumbnail Downloader →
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
        heading="YouTube Tags Extractor & Generator FAQs"
        faqs={TAGS_EXTRACTOR_FAQS}
      />
    </div>
  );
};
