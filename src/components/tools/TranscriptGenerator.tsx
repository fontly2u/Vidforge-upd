import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ViewState } from '../../types/index.ts';
import { downloadFile, parseStrictYouTubeUrl } from '../../utils/youtube.ts';
import {
  countQueryMatches,
  cuesToSrt,
  cuesToText,
  cuesToVtt,
  ParsedTranscriptCue,
} from '../../utils/transcriptParser.ts';
import { sanitizeUserFacingError } from '../../utils/sanitizeMessage.ts';
import { TRANSCRIPT_GENERATOR_FAQS } from '../../data/faqs.ts';
import { ToolFaqList } from './ToolFaqList.tsx';

interface TranscriptGeneratorProps {
  initialUrl?: string;
  onNavigate?: (view: ViewState) => void;
  onSendToSummarizer: (transcriptText: string, videoUrl?: string) => void;
  isFavorite: boolean;
  onToggleFavorite: () => void;
}

interface RetrievedTranscriptSegment {
  text: string;
  offsetMs: number | null;
  durationMs: number | null;
  timecode: string | null;
  startSeconds: number | null;
  endSeconds: number | null;
}

interface TranscriptApiResponse {
  videoId: string;
  videoUrl: string;
  canonicalUrl: string;
  provider: 'gemini' | 'supadata';
  mode: 'native';
  language: string | null;
  availableLanguages: string[];
  hasTimestamps: boolean;
  segments: RetrievedTranscriptSegment[];
  fullText: string;
  wordCount: number;
  charCount: number;
}

interface ApiErrorResponse {
  error?: {
    code?: string;
    message?: string;
  };
}

const SUMMARIZER_RECOMMENDED_LIMIT = 48_000;

const NEUTRAL_LOADING_MESSAGES = [
  'Processing your video...',
  'Your video is being transcribed...',
  'Transcription in progress. Please wait.',
  'Almost there...',
] as const;

function parseGeminiTranscriptOutput(
  rawText: string,
  videoId: string,
  videoUrl: string,
  canonicalUrl: string
): TranscriptApiResponse {
  const clean = rawText.trim();
  const lines = clean.split('\n').map((l) => l.trim()).filter(Boolean);
  const segments: RetrievedTranscriptSegment[] = [];

  for (const line of lines) {
    if (line.startsWith('[ERROR:') || line.startsWith('{"error":')) {
      continue;
    }
    const match = line.match(/^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(.*)$/);
    if (match) {
      const timecode = match[1];
      const text = match[2].trim();
      const parts = timecode.split(':').map(Number);
      let startSeconds = 0;
      if (parts.length === 2) {
        startSeconds = parts[0] * 60 + parts[1];
      } else if (parts.length === 3) {
        startSeconds = parts[0] * 3600 + parts[1] * 60 + parts[2];
      }
      segments.push({
        timecode,
        startSeconds,
        endSeconds: null,
        durationMs: null,
        offsetMs: startSeconds * 1000,
        text,
      });
    } else if (segments.length > 0) {
      segments[segments.length - 1].text += ' ' + line;
    } else if (line) {
      segments.push({
        timecode: null,
        startSeconds: null,
        endSeconds: null,
        durationMs: null,
        offsetMs: null,
        text: line,
      });
    }
  }

  for (let i = 0; i < segments.length; i++) {
    const curr = segments[i];
    if (curr.startSeconds !== null) {
      const next = segments[i + 1];
      if (next && next.startSeconds !== null) {
        curr.endSeconds = Math.max(curr.startSeconds + 1, next.startSeconds);
      } else {
        curr.endSeconds = curr.startSeconds + 4;
      }
      curr.durationMs =
        curr.endSeconds !== null ? (curr.endSeconds - curr.startSeconds) * 1000 : null;
    }
  }

  const fullText = segments.map((s) => s.text).join(' ').trim();
  const wordCount = fullText ? fullText.split(/\s+/).filter(Boolean).length : 0;
  const charCount = fullText.length;
  const hasTimestamps = segments.some((s) => s.timecode !== null);

  return {
    videoId,
    videoUrl,
    canonicalUrl,
    provider: 'gemini',
    mode: 'native',
    language: 'Auto-detected',
    availableLanguages: [],
    hasTimestamps,
    segments,
    fullText,
    wordCount,
    charCount,
  };
}

function renderHighlightedText(text: string, query: string): React.ReactNode {
  const trimmed = query.trim();
  if (!trimmed) return text;

  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);
  const lowerQuery = trimmed.toLowerCase();

  return parts.map((part, idx) =>
    part.toLowerCase() === lowerQuery ? (
      <mark
        key={idx}
        className="bg-[#2878FF]/35 text-white rounded px-0.5 border border-[#568DFF]/40"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const TranscriptGenerator: React.FC<TranscriptGeneratorProps> = ({
  initialUrl = '',
  onSendToSummarizer,
  isFavorite,
  onToggleFavorite,
}) => {
  const [videoUrl, setVideoUrl] = useState(initialUrl);
  const [transcriptData, setTranscriptData] = useState<TranscriptApiResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [showTimestamps, setShowTimestamps] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loadingStepIndex, setLoadingStepIndex] = useState(0);

  useEffect(() => {
    if (!isLoading) {
      setLoadingStepIndex(0);
      return;
    }
    const timer = window.setInterval(() => {
      setLoadingStepIndex((prev) =>
        prev < NEUTRAL_LOADING_MESSAGES.length - 1 ? prev + 1 : 1
      );
    }, 2800);
    return () => window.clearInterval(timer);
  }, [isLoading]);

  const exportCues: ParsedTranscriptCue[] = useMemo(() => {
    if (!transcriptData) return [];
    return transcriptData.segments.map((seg) => ({
      timecode: seg.timecode,
      startSeconds: seg.startSeconds,
      endSeconds: seg.endSeconds,
      text: seg.text,
    }));
  }, [transcriptData]);

  const hasTimestamps = Boolean(transcriptData?.hasTimestamps);

  const filteredSegments = useMemo(() => {
    const segs = transcriptData?.segments ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return segs;
    return segs.filter((s) => s.text.toLowerCase().includes(q));
  }, [transcriptData, searchQuery]);

  const totalMatchCount = useMemo(() => {
    if (!searchQuery.trim()) return 0;
    return filteredSegments.reduce(
      (sum, seg) => sum + countQueryMatches(seg.text, searchQuery),
      0
    );
  }, [filteredSegments, searchQuery]);

  const handleGetTranscript = async (overrideUrl?: string) => {
    if (isLoading) return;

    const raw = overrideUrl ?? videoUrl;
    setErrorMessage(null);
    setCopied(false);

    const validation = parseStrictYouTubeUrl(raw);
    if (!validation.ok) {
      setTranscriptData(null);
      setErrorMessage(validation.error);
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setTranscriptData(null);
      setErrorMessage(
        'You appear to be offline. Retrieving a YouTube transcript requires an internet connection.'
      );
      return;
    }

    setIsLoading(true);
    setTranscriptData(null);

    try {
      const response = await fetch('/api/transcript', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/plain, application/json',
        },
        body: JSON.stringify({ url: raw.trim() }),
      });

      if (!response.ok) {
        let errorMsg = 'Unable to transcribe this YouTube video right now.';
        try {
          const errJson = await response.json();
          if (errJson?.error?.message) {
            errorMsg = errJson.error.message;
          }
        } catch {
          const errText = await response.text().catch(() => '');
          if (errText) errorMsg = errText;
        }
        setTranscriptData(null);
        setErrorMessage(sanitizeUserFacingError(errorMsg));
        return;
      }

      const reader = response.body?.getReader();
      if (!reader) {
        const fullText = await response.text();
        if (fullText.includes('[ERROR:')) {
          const errMatch = fullText.match(/\[ERROR:\s*(.*?)\]/);
          setTranscriptData(null);
          setErrorMessage(
            sanitizeUserFacingError(errMatch ? errMatch[1] : 'Transcription failed.')
          );
          return;
        }
        const parsed = parseGeminiTranscriptOutput(
          fullText,
          validation.videoId,
          raw.trim(),
          validation.canonicalUrl
        );
        if (parsed.segments.length === 0) {
          setTranscriptData(null);
          setErrorMessage('No spoken words were detected in this video.');
          return;
        }
        setTranscriptData(parsed);
        setShowTimestamps(Boolean(parsed.hasTimestamps));
        setSearchQuery('');
        return;
      }

      const decoder = new TextDecoder();
      let accumulatedText = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        accumulatedText += decoder.decode(value, { stream: true });

        const progressive = parseGeminiTranscriptOutput(
          accumulatedText,
          validation.videoId,
          raw.trim(),
          validation.canonicalUrl
        );
        if (progressive.segments.length > 0) {
          setTranscriptData(progressive);
        }
      }

      accumulatedText += decoder.decode();

      if (accumulatedText.includes('[ERROR:')) {
        const errMatch = accumulatedText.match(/\[ERROR:\s*(.*?)\]/);
        setErrorMessage(
          sanitizeUserFacingError(
            errMatch ? errMatch[1] : 'An error occurred during transcription.'
          )
        );
      }

      const finalParsed = parseGeminiTranscriptOutput(
        accumulatedText,
        validation.videoId,
        raw.trim(),
        validation.canonicalUrl
      );

      if (finalParsed.segments.length === 0) {
        setTranscriptData(null);
        setErrorMessage('No spoken words were detected in this video.');
        return;
      }

      setTranscriptData(finalParsed);
      setShowTimestamps(Boolean(finalParsed.hasTimestamps));
      setSearchQuery('');
    } catch {
      setTranscriptData(null);
      setErrorMessage(
        'Network error while contacting the server. Check your internet connection and try again.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handlePasteFromClipboard = async () => {
    setErrorMessage(null);
    try {
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        setErrorMessage('Your clipboard appears empty.');
        return;
      }
      setVideoUrl(text.trim());
    } catch {
      setErrorMessage('Clipboard access was blocked. Paste the YouTube URL directly into the box.');
    }
  };

  const handleClearResult = () => {
    setTranscriptData(null);
    setSearchQuery('');
    setErrorMessage(null);
    setCopied(false);
    setShowTimestamps(true);
  };

  const handleCopy = async () => {
    if (!transcriptData) return;
    const text = cuesToText(exportCues, hasTimestamps && showTimestamps);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setErrorMessage('Unable to copy automatically. Select the text or download TXT instead.');
    }
  };

  const handleDownloadTxt = () => {
    if (!transcriptData) return;
    const text = cuesToText(exportCues, hasTimestamps && showTimestamps);
    downloadFile(
      text,
      `transcript-${transcriptData.videoId}.txt`,
      'text/plain;charset=utf-8'
    );
  };

  const handleDownloadSrt = () => {
    if (!transcriptData || !hasTimestamps) return;
    const srt = cuesToSrt(exportCues);
    if (!srt) {
      setErrorMessage('SRT download is only available when genuine timestamps are returned.');
      return;
    }
    downloadFile(srt, `transcript-${transcriptData.videoId}.srt`, 'text/plain;charset=utf-8');
  };

  const handleDownloadVtt = () => {
    if (!transcriptData || !hasTimestamps) return;
    const vtt = cuesToVtt(exportCues);
    if (!vtt) {
      setErrorMessage('WebVTT download is only available when genuine timestamps are returned.');
      return;
    }
    downloadFile(vtt, `transcript-${transcriptData.videoId}.vtt`, 'text/vtt;charset=utf-8');
  };

  const handleSendToSummarizerClick = () => {
    if (!transcriptData) return;
    // Preserve authentic timestamps when available; never invent timestamps
    const handedText = cuesToText(exportCues, hasTimestamps);
    onSendToSummarizer(handedText, transcriptData.videoUrl || transcriptData.canonicalUrl);
  };

  return (
    <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-8 flex flex-col gap-8">
      {/* 1. Breadcrumbs */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-[#A1A7B3]">
        <Link to="/" className="hover:text-white cursor-pointer transition-colors">
          Home
        </Link>
        <span>/</span>
        <Link to="/tools/" className="hover:text-white cursor-pointer transition-colors">
          YouTube Tools
        </Link>
        <span>/</span>
        <span className="text-white font-medium">Transcript Generator</span>
      </nav>

      {/* 2. Tool Title & Intro */}
      <section className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1.5 max-w-2xl">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-headline">
              YouTube Transcript Generator
            </h1>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#2878FF]/15 text-[#568DFF] border border-[#2878FF]/30 font-medium">
              Word for Word · Timestamps
            </span>
          </div>
          <p className="text-sm sm:text-base text-[#A1A7B3]">
            Paste a public YouTube video URL (video, Shorts, or youtu.be) to transcribe its spoken words word for word with timestamps, copy or export TXT/SRT/VTT files, and send the transcript directly to the Summarizer.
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

      {/* 3. Main URL Input Interface */}
      <section className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 sm:p-6 flex flex-col gap-4 shadow-lg">
        <label htmlFor="yt-transcript-url" className="text-sm font-semibold text-white">
          YouTube Video URL
        </label>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1 flex items-center">
            <span className="material-symbols-outlined text-[20px] text-[#A1A7B3] absolute left-3.5 pointer-events-none">
              link
            </span>
            <input
              id="yt-transcript-url"
              type="url"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void handleGetTranscript()}
              placeholder="https://www.youtube.com/watch?v=... (watch, youtu.be, shorts, embed)"
              className="w-full min-h-[44px] pl-10 pr-28 py-2.5 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white placeholder-[#A1A7B3] text-sm focus:border-[#2878FF] focus:outline-none focus:ring-1 focus:ring-[#2878FF] transition-all"
            />
            <div className="absolute right-2 flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handlePasteFromClipboard()}
                className="px-2.5 py-1 rounded bg-[#1C202A] border border-[#292E39] text-[#A1A7B3] hover:text-white text-xs font-medium cursor-pointer"
              >
                Paste
              </button>
              <button
                type="button"
                onClick={() => {
                  setVideoUrl('');
                  setErrorMessage(null);
                }}
                className="px-2.5 py-1 rounded bg-[#1C202A] border border-[#292E39] text-[#A1A7B3] hover:text-white text-xs font-medium cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={isLoading}
            onClick={() => void handleGetTranscript()}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2.5 rounded-lg bg-[#FF4545] hover:bg-[#FF5450] text-[#0B0D12] font-semibold text-sm sm:text-base whitespace-nowrap transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <span className={`material-symbols-outlined text-[18px] ${isLoading ? 'animate-spin' : ''}`}>
              {isLoading ? 'progress_activity' : 'subtitles'}
            </span>
            <span>{isLoading ? 'Transcribing...' : 'Get Transcript'}</span>
          </button>
        </div>

        {errorMessage ? (
          <div
            role="alert"
            className="flex items-start gap-2 text-[#FF5449] text-xs bg-[#3B1210] border border-[#FF5449]/40 p-3 rounded-lg"
          >
            <span className="material-symbols-outlined text-[16px] shrink-0 pt-0.5">error</span>
            <span>{errorMessage}</span>
          </div>
        ) : (
          <div className="flex items-start gap-2 text-[#A1A7B3] text-xs">
            <span className="material-symbols-outlined text-[16px] text-[#568DFF] shrink-0 pt-0.5">
              info
            </span>
            <span>
              Word-for-word spoken transcription with [mm:ss] timestamps. Supported formats: watch, youtu.be, shorts, and embed links.
            </span>
          </div>
        )}
      </section>

      {/* 4. Results Area */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Main Transcript Card (2 cols) */}
        <div className="lg:col-span-2 bg-[#1C202A] border border-[#292E39] rounded-xl flex flex-col shadow-xl overflow-hidden">
          {/* Toolbar */}
          <div className="px-5 py-4 border-b border-[#292E39] flex flex-wrap items-center justify-between gap-3 bg-[#171A22]/70">
            <div className="flex flex-wrap items-center gap-3">
              {isLoading ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-[#568DFF] bg-[#001945] border border-[#2878FF]/30 px-3 py-1 rounded-full font-medium">
                  <span className="material-symbols-outlined text-[14px] animate-spin">progress_activity</span>
                  <span>
                    {transcriptData && transcriptData.segments.length > 0
                      ? `Transcription in progress (${transcriptData.segments.length} ${transcriptData.segments.length === 1 ? 'segment' : 'segments'})...`
                      : NEUTRAL_LOADING_MESSAGES[loadingStepIndex]}
                  </span>
                </span>
              ) : transcriptData ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-[#25C685] bg-[#0D2B20] border border-[#25C685]/30 px-3 py-1 rounded-full font-medium">
                  <span className="material-symbols-outlined text-[14px]">check_circle</span>
                  <span>
                    {transcriptData.segments.length}{' '}
                    {transcriptData.segments.length === 1 ? 'segment' : 'segments'} transcribed
                  </span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs text-[#A1A7B3] bg-[#0B0D12] border border-[#292E39] px-3 py-1 rounded-full font-medium">
                  <span>No Transcript Loaded</span>
                </span>
              )}

              <label
                className={`inline-flex items-center gap-2 text-xs select-none ${
                  transcriptData && hasTimestamps
                    ? 'text-[#A1A7B3] cursor-pointer hover:text-white'
                    : 'text-[#A1A7B3]/50 cursor-not-allowed'
                }`}
                title={
                  transcriptData && !hasTimestamps
                    ? 'No timestamps are available for this transcript.'
                    : 'Toggle timestamp visibility'
                }
              >
                <input
                  type="checkbox"
                  checked={hasTimestamps && showTimestamps}
                  disabled={!transcriptData || !hasTimestamps}
                  onChange={(e) => setShowTimestamps(e.target.checked)}
                  className="rounded bg-[#0B0D12] border-[#292E39] text-[#2878FF] focus:ring-[#2878FF] w-4 h-4 disabled:opacity-50"
                />
                <span>Show timestamps</span>
              </label>
            </div>

            {/* Functional Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!transcriptData}
                onClick={() => void handleCopy()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  copied
                    ? 'bg-[#0D2B20] border-[#25C685] text-[#25C685]'
                    : 'bg-[#0B0D12] border-[#292E39] text-white hover:border-[#3A4150]'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">
                  {copied ? 'check' : 'content_copy'}
                </span>
                <span>{copied ? 'Copied!' : 'Copy Transcript'}</span>
              </button>

              <button
                type="button"
                disabled={!transcriptData}
                onClick={handleDownloadTxt}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white hover:border-[#3A4150] text-xs font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <span className="material-symbols-outlined text-[16px]">download</span>
                <span>TXT</span>
              </button>

              <button
                type="button"
                disabled={!transcriptData || !hasTimestamps}
                onClick={handleDownloadSrt}
                title={
                  transcriptData && !hasTimestamps
                    ? 'SRT download requires timestamped transcript segments.'
                    : 'Download SRT subtitle file'
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white hover:border-[#3A4150] text-xs font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <span className="material-symbols-outlined text-[16px]">subtitles</span>
                <span>SRT</span>
              </button>

              <button
                type="button"
                disabled={!transcriptData || !hasTimestamps}
                onClick={handleDownloadVtt}
                title={
                  transcriptData && !hasTimestamps
                    ? 'WebVTT download requires timestamped transcript segments.'
                    : 'Download WebVTT subtitle file'
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white hover:border-[#3A4150] text-xs font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <span className="material-symbols-outlined text-[16px]">description</span>
                <span>VTT</span>
              </button>

              <button
                type="button"
                disabled={!transcriptData}
                onClick={handleClearResult}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0D12] border border-[#292E39] text-[#A1A7B3] hover:text-white hover:border-[#3A4150] text-xs font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <span className="material-symbols-outlined text-[16px]">delete_outline</span>
                <span>Clear Result</span>
              </button>
            </div>
          </div>

          {/* No-timestamps notice when provider returned plain text */}
          {transcriptData && !hasTimestamps && (
            <div className="px-5 py-2.5 bg-[#2A200E] border-b border-[#FFB547]/30 flex items-center gap-2 text-xs text-[#FFB547]">
              <span className="material-symbols-outlined text-[15px] shrink-0">info</span>
              <span>
                No timestamp offsets were returned for this video. SRT and VTT exports are disabled because VidForge does not invent timestamps.
              </span>
            </div>
          )}

          {/* Filter Search Bar */}
          <div className="px-5 py-2.5 bg-[#0B0D12] border-b border-[#292E39] flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[180px] flex items-center">
              <span className="material-symbols-outlined text-[#A1A7B3] text-[16px] absolute left-3 pointer-events-none">
                filter_list
              </span>
              <input
                type="text"
                disabled={!transcriptData}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search phrases in transcript..."
                className="w-full bg-[#171A22] text-xs text-white placeholder-[#A1A7B3] pl-8 pr-8 py-1.5 rounded border border-[#292E39] focus:outline-none focus:border-[#2878FF] disabled:opacity-50"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 text-xs text-[#A1A7B3] hover:text-white cursor-pointer"
                  aria-label="Clear search"
                >
                  ×
                </button>
              )}
            </div>
            <span className="text-xs text-[#A1A7B3] font-mono shrink-0">
              {transcriptData
                ? searchQuery.trim()
                  ? `${totalMatchCount} ${totalMatchCount === 1 ? 'match' : 'matches'} · ${filteredSegments.length}/${transcriptData.segments.length}`
                  : `${transcriptData.wordCount.toLocaleString()} words · ${transcriptData.charCount.toLocaleString()} chars`
                : '0 words · 0 chars'}
            </span>
          </div>

          {/* Readable Transcript Display */}
          <div className="p-6 flex flex-col gap-3 max-h-[500px] overflow-y-auto leading-relaxed divide-y divide-[#292E39]/40">
            {isLoading && (!transcriptData || transcriptData.segments.length === 0) ? (
              <div className="py-12 text-center text-[#A1A7B3] text-sm flex flex-col items-center gap-2">
                <span className="material-symbols-outlined text-[32px] text-[#568DFF] animate-spin">
                  progress_activity
                </span>
                <p className="text-white font-medium">{NEUTRAL_LOADING_MESSAGES[loadingStepIndex]}</p>
                <p className="text-xs text-[#A1A7B3]">
                  Generating your word-for-word transcript with timestamps.
                </p>
              </div>
            ) : !transcriptData ? (
              <div className="py-12 text-center text-[#A1A7B3] text-sm flex flex-col items-center gap-2">
                <span className="material-symbols-outlined text-[32px] text-[#568DFF]/60">
                  subtitles
                </span>
                <p className="text-white font-semibold">No transcript retrieved yet</p>
                <p className="text-xs text-[#A1A7B3] max-w-md">
                  Paste a supported YouTube video URL above and click <strong className="text-white">Get Transcript</strong> to generate its word-for-word spoken transcript with timestamps.
                </p>
              </div>
            ) : filteredSegments.length > 0 ? (
              filteredSegments.map((seg, idx) => (
                <div
                  key={idx}
                  className="pt-3 first:pt-0 flex gap-4 items-start group hover:bg-[#222734]/30 rounded p-1.5 transition-colors"
                >
                  {hasTimestamps && showTimestamps && seg.timecode && (
                    <span className="font-mono text-xs text-[#568DFF] tabular-nums shrink-0 pt-0.5 bg-[#001945]/60 px-2 py-0.5 rounded border border-[#2878FF]/20">
                      {seg.timecode}
                    </span>
                  )}
                  <p className="text-sm sm:text-[15px] text-white flex-1 leading-normal selection:bg-[#2878FF]/30">
                    {renderHighlightedText(seg.text, searchQuery)}
                  </p>
                </div>
              ))
            ) : (
              <div className="py-12 text-center text-[#A1A7B3] text-sm">
                No matching segments found for &ldquo;{searchQuery}&rdquo;.
              </div>
            )}
          </div>
        </div>

        {/* Sidebar Actions & Metadata */}
        <aside className="flex flex-col gap-6">
          {/* Send to Summarizer Card */}
          <div className="bg-[#1C202A] border border-[#292E39] rounded-xl p-5 flex flex-col gap-3 shadow-lg">
            <span className="text-xs font-semibold text-[#568DFF] uppercase tracking-wider">
              Recommended Next Step
            </span>
            <h2 className="text-base font-semibold text-white">
              Summarize this transcript
            </h2>
            <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
              Send the complete retrieved transcript (and its genuine timestamps, when available) straight to Transcript Summarizer for all five summary modes.
            </p>
            {transcriptData && transcriptData.charCount > SUMMARIZER_RECOMMENDED_LIMIT && (
              <p className="text-xs text-[#FFB547] bg-[#2A200E] border border-[#FFB547]/30 rounded-lg p-2.5">
                Note: This transcript exceeds the Summarizer&apos;s {SUMMARIZER_RECOMMENDED_LIMIT.toLocaleString()}-character limit. Trim or split it before summarizing.
              </p>
            )}
            <button
              type="button"
              disabled={!transcriptData}
              onClick={handleSendToSummarizerClick}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-lg bg-[#2878FF] hover:bg-[#568DFF] text-[#0B0D12] font-semibold text-sm whitespace-nowrap transition-colors cursor-pointer mt-1 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <span>Send to Transcript Summarizer</span>
              <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
            </button>
            <Link
              to="/tools/transcript-summarizer/"
              className="text-xs font-medium text-[#568DFF] hover:text-white transition-colors pt-1 w-fit"
            >
              Or open Transcript Summarizer directly →
            </Link>
          </div>

          {/* Retrieved Transcript Details */}
          <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 flex flex-col gap-3">
            <span className="text-xs font-semibold text-[#A1A7B3] uppercase tracking-wider">
              Transcript Details
            </span>

            {transcriptData ? (
              <dl className="flex flex-col gap-2.5 text-xs">
                <div>
                  <dt className="text-[#A1A7B3]">Video URL</dt>
                  <dd className="text-white break-all mt-0.5">{transcriptData.videoUrl}</dd>
                </div>
                <div>
                  <dt className="text-[#A1A7B3]">Video ID</dt>
                  <dd className="font-mono text-[#568DFF] mt-0.5">{transcriptData.videoId}</dd>
                </div>
                <div>
                  <dt className="text-[#A1A7B3]">Language</dt>
                  <dd className="text-white mt-0.5">
                    {transcriptData.language || 'Auto-detected'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#A1A7B3]">Timestamps</dt>
                  <dd className={hasTimestamps ? 'text-[#25C685] mt-0.5' : 'text-[#FFB547] mt-0.5'}>
                    {hasTimestamps ? 'Available (SRT/VTT enabled)' : 'Unavailable (TXT only)'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#A1A7B3]">Length</dt>
                  <dd className="font-mono text-white mt-0.5">
                    {transcriptData.wordCount.toLocaleString()} words · {transcriptData.charCount.toLocaleString()} chars
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="text-xs text-[#A1A7B3] leading-relaxed">
                Submit a YouTube video URL to view video ID, detected language, timestamp availability, word count, and character count.
              </p>
            )}
          </div>
        </aside>
      </section>

      {/* 5. How it Works, URL Rules & Connected Workflow */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-[#292E39]">
        <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <span className="material-symbols-outlined text-[#2878FF] text-[20px]">help</span>
            <span>Supported URLs &amp; How to Use</span>
          </h2>
          <ol className="list-decimal list-inside flex flex-col gap-2 text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            <li>
              Paste a full public YouTube URL (<span className="font-mono text-white">watch</span>, <span className="font-mono text-white">youtu.be</span>, <span className="font-mono text-white">shorts</span>, <span className="font-mono text-white">embed</span>, or <span className="font-mono text-white">live</span>). Bare 11-character video IDs are not accepted here.
            </li>
            <li>Click <strong className="text-white">Get Transcript</strong> to stream a word-for-word spoken transcript with <span className="font-mono text-white">[mm:ss]</span> timecodes.</li>
            <li>Search phrases, toggle timestamps, export <strong className="text-white">TXT / SRT / VTT</strong>, or hand off directly to <strong className="text-white">Transcript Summarizer</strong>.</li>
          </ol>
        </div>

        <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <span className="material-symbols-outlined text-[#25C685] text-[20px]">verified</span>
            <span>Export Formats &amp; Honest Limitations</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            VidForge transcribes spoken dialogue verbatim without adding summaries or inventing timecodes. <strong className="text-white">TXT</strong> exports plain text (with or without timestamps), while <strong className="text-white">SRT</strong> and <strong className="text-white">VTT</strong> generate subtitle cue files whenever timestamps are returned. Private, age-restricted, deleted, or purely instrumental videos cannot be transcribed.
          </p>
        </div>
      </section>

      <section className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-sm sm:text-base font-semibold text-white">Continue Your YouTube Workflow</h2>
          <p className="text-xs text-[#A1A7B3]">
            Turn your transcript into structured takeaways, video titles, or search tags.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold">
          <Link
            to="/tools/transcript-summarizer/"
            className="px-3.5 py-2 rounded-lg bg-[#1C202A] border border-[#292E39] hover:border-[#2878FF] text-white transition-colors"
          >
            Transcript Summarizer →
          </Link>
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
        </div>
      </section>

      <ToolFaqList
        heading="YouTube Transcript Generator FAQs"
        faqs={TRANSCRIPT_GENERATOR_FAQS}
      />
    </div>
  );
};
