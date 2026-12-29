import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ViewState } from '../../types/index.ts';
import { downloadFile } from '../../utils/youtube.ts';
import { sanitizeUserFacingError } from '../../utils/sanitizeMessage.ts';
import { TRANSCRIPT_SUMMARIZER_FAQS } from '../../data/faqs.ts';
import { ToolFaqList } from './ToolFaqList.tsx';

interface TranscriptSummarizerProps {
  initialTranscript?: string;
  initialUrl?: string;
  handoverVersion?: number;
  onNavigate?: (view: ViewState) => void;
  isFavorite: boolean;
  onToggleFavorite: () => void;
}

type SummaryFormat = 'Key Points' | 'Short' | 'Detailed' | 'Takeaways' | 'Chapters';

interface DetailedSection {
  heading: string;
  content: string;
}

interface ChapterItem {
  timestamp: string | null;
  title: string;
  description: string;
}

interface SummaryResult {
  centralSubject: string;
  keyPoints: string[];
  short: string;
  detailed: DetailedSection[];
  takeaways: string[];
  chapters: ChapterItem[];
  timestampsAvailable: boolean;
  chunked: boolean;
  chunksProcessed: number;
  provider: 'gemini' | 'groq';
  model: string;
  fallbackUsed: boolean;
}

interface ApiErrorResponse {
  error?: {
    code?: string;
    message?: string;
  };
}

const MIN_TRANSCRIPT_CHARS = 30;
const MAX_TRANSCRIPT_CHARS = 48_000;

const SUMMARY_LOADING_MESSAGES = [
  'Processing your transcript...',
  'Generating your summary...',
  'Please wait...',
] as const;

export const TranscriptSummarizer: React.FC<TranscriptSummarizerProps> = ({
  initialTranscript = '',
  initialUrl = '',
  handoverVersion = 0,
  isFavorite,
  onToggleFavorite,
}) => {
  const [videoUrl, setVideoUrl] = useState(initialUrl);
  const [transcriptText, setTranscriptText] = useState(initialTranscript);
  const [format, setFormat] = useState<SummaryFormat>('Key Points');
  const [copied, setCopied] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [currentSummary, setCurrentSummary] = useState<SummaryResult | null>(null);
  const [handoverNotice, setHandoverNotice] = useState(false);
  const [loadingStepIndex, setLoadingStepIndex] = useState(0);

  useEffect(() => {
    if (!isProcessing) {
      setLoadingStepIndex(0);
      return;
    }
    const timer = window.setInterval(() => {
      setLoadingStepIndex((prev) =>
        prev < SUMMARY_LOADING_MESSAGES.length - 1 ? prev + 1 : 0
      );
    }, 2500);
    return () => window.clearInterval(timer);
  }, [isProcessing]);

  // Sync transcript and clear stale summary/errors on every handover from Transcript Generator
  useEffect(() => {
    if (handoverVersion > 0 && initialTranscript) {
      setTranscriptText(initialTranscript);
      setVideoUrl(initialUrl || '');
      setCurrentSummary(null);
      setErrorMessage(null);
      setCopied(false);
      setHandoverNotice(true);
    } else if (handoverVersion === 0 && initialTranscript) {
      setTranscriptText(initialTranscript);
      setCurrentSummary(null);
      setErrorMessage(null);
    }
  }, [handoverVersion, initialTranscript, initialUrl]);

  const charCount = transcriptText.trim().length;
  const isOverLimit = charCount > MAX_TRANSCRIPT_CHARS;

  const runSummarize = async (regenerate: boolean) => {
    if (isProcessing) return;

    const trimmed = transcriptText.trim();
    if (trimmed.length < MIN_TRANSCRIPT_CHARS) {
      setErrorMessage(
        `Please paste a transcript of at least ${MIN_TRANSCRIPT_CHARS} characters before summarizing.`
      );
      return;
    }

    if (trimmed.length > MAX_TRANSCRIPT_CHARS) {
      setErrorMessage(
        `This transcript is ${trimmed.length.toLocaleString()} characters, which exceeds the ${MAX_TRANSCRIPT_CHARS.toLocaleString()}-character limit. Split it into smaller parts—VidForge does not silently truncate transcripts.`
      );
      return;
    }

    setIsProcessing(true);
    setErrorMessage(null);
    setCopied(false);

    try {
      const response = await fetch('/api/summarize-transcript', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          transcript: trimmed,
          regenerate,
        }),
      });

      let payload: SummaryResult & ApiErrorResponse;
      try {
        payload = (await response.json()) as SummaryResult & ApiErrorResponse;
      } catch {
        setErrorMessage('Received an unexpected response from the server. Please try again.');
        return;
      }

      if (!response.ok) {
        setErrorMessage(
          sanitizeUserFacingError(
            payload?.error?.message ||
              'Unable to summarize this transcript right now. Please try again.'
          )
        );
        return;
      }

      if (
        !payload ||
        !Array.isArray(payload.keyPoints) ||
        typeof payload.short !== 'string' ||
        !Array.isArray(payload.detailed) ||
        !Array.isArray(payload.takeaways) ||
        !Array.isArray(payload.chapters)
      ) {
        setErrorMessage('The server returned an incomplete summary. Please try again.');
        return;
      }

      setCurrentSummary(payload);
    } catch {
      setErrorMessage(
        'Network error while contacting the server. Check your connection and try again.'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const getSummaryTextForExport = (): string => {
    if (!currentSummary) return '';
    switch (format) {
      case 'Key Points':
        return currentSummary.keyPoints.map((p) => `• ${p}`).join('\n');
      case 'Short':
        return currentSummary.short;
      case 'Detailed':
        return currentSummary.detailed
          .map((section) => `${section.heading}\n${section.content}`)
          .join('\n\n');
      case 'Takeaways':
        return currentSummary.takeaways.map((t) => `• ${t}`).join('\n');
      case 'Chapters':
        return currentSummary.chapters
          .map((c, idx) => {
            const prefix = c.timestamp ? c.timestamp : `Part ${idx + 1}`;
            return `${prefix} - ${c.title}: ${c.description}`;
          })
          .join('\n');
    }
  };

  const handleCopy = () => {
    const text = getSummaryTextForExport();
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadTxt = () => {
    const text = getSummaryTextForExport();
    if (!text) return;
    downloadFile(text, `summary-${format.toLowerCase().replace(/\s+/g, '-')}.txt`);
  };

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
        <span className="text-white font-medium">Transcript Summarizer</span>
      </nav>

      {/* 2. Tool Title & Intro */}
      <section className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1.5 max-w-2xl">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-headline">
              YouTube Transcript Summarizer
            </h1>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#2878FF]/15 text-[#568DFF] border border-[#2878FF]/30 font-medium">
              Multi-Format Summaries
            </span>
          </div>
          <p className="text-sm sm:text-base text-[#A1A7B3]">
            Paste any video transcript (or send one from Transcript Generator) to create concise summaries, key takeaways, or chapter breakdowns.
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

      {/* 3. Input Panel + Results */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column (5 cols): Input Panel */}
        <section className="lg:col-span-5 bg-[#171A22] border border-[#292E39] rounded-xl p-5 sm:p-6 flex flex-col gap-4 shadow-xl">
          <h2 className="text-base font-semibold text-white border-b border-[#292E39] pb-3">
            Source Content
          </h2>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-white">Video URL (optional reference)</span>
            <input
              type="url"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="https://youtube.com/watch?v=..."
              className="w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white placeholder-[#A1A7B3] text-sm focus:border-[#2878FF] focus:outline-none"
            />
            <span className="text-[11px] text-[#A1A7B3]">
              Summaries analyze the transcript text below directly.{' '}
              <Link to="/tools/transcript-generator/" className="text-[#568DFF] hover:underline">
                Extract a transcript from a URL first →
              </Link>
            </span>
          </label>

          <label className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">Transcript text</span>
              <button
                type="button"
              onClick={() => {
                setTranscriptText('');
                setCurrentSummary(null);
                setErrorMessage(null);
                setHandoverNotice(false);
              }}
              className="text-[11px] text-[#A1A7B3] hover:text-white cursor-pointer"
            >
              Clear
            </button>
          </div>
          {handoverNotice && (
            <div className="flex items-center justify-between gap-2 text-[11px] text-[#568DFF] bg-[#001945]/50 border border-[#2878FF]/30 px-2.5 py-1.5 rounded-lg">
              <span>New transcript loaded from Transcript Generator. Previous summary cleared.</span>
              <button
                type="button"
                onClick={() => setHandoverNotice(false)}
                className="text-[#A1A7B3] hover:text-white cursor-pointer shrink-0"
                aria-label="Dismiss notice"
              >
                ×
              </button>
            </div>
          )}
          <textarea
            rows={7}
            value={transcriptText}
            onChange={(e) => {
              setTranscriptText(e.target.value);
              if (handoverNotice) setHandoverNotice(false);
            }}
            placeholder="Paste raw transcript with or without timestamps..."
            className={`w-full p-3.5 rounded-lg bg-[#0B0D12] border text-white text-xs sm:text-sm font-mono leading-relaxed focus:outline-none resize-y ${
              isOverLimit
                ? 'border-[#FF5449] focus:border-[#FF5449]'
                : 'border-[#292E39] focus:border-[#2878FF]'
            }`}
          />
            <div className="flex items-center justify-between text-[11px]">
              <span className={isOverLimit ? 'text-[#FF5449] font-medium' : 'text-[#A1A7B3]'}>
                {isOverLimit
                  ? 'Exceeds limit — split into smaller sections'
                  : charCount > 12_000
                    ? 'Long transcript — will be processed in ordered sections'
                    : 'Supports transcripts with or without timestamps'}
              </span>
              <span className={`font-mono shrink-0 ml-2 ${isOverLimit ? 'text-[#FF5449]' : 'text-[#A1A7B3]'}`}>
                {charCount.toLocaleString()} / {MAX_TRANSCRIPT_CHARS.toLocaleString()}
              </span>
            </div>
          </label>

          {/* Format selection */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold text-white">Summary format</span>
            <div className="flex flex-wrap gap-2">
              {(['Key Points', 'Short', 'Detailed', 'Takeaways', 'Chapters'] as SummaryFormat[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFormat(f)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    format === f
                      ? 'bg-[#2878FF] text-[#0B0D12] border-[#2878FF] font-semibold'
                      : 'bg-[#0B0D12] text-[#A1A7B3] border-[#292E39] hover:text-white'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 text-[#FF5449] text-xs bg-[#3B1210] border border-[#FF5449]/40 p-3 rounded-lg"
            >
              <span className="material-symbols-outlined text-[16px] shrink-0 pt-0.5">error</span>
              <span>{errorMessage}</span>
            </div>
          )}

          <button
            type="button"
            disabled={isProcessing || isOverLimit}
            onClick={() => runSummarize(false)}
            className="w-full min-h-[44px] rounded-lg bg-[#2878FF] hover:bg-[#568DFF] text-[#0B0D12] font-semibold text-sm transition-colors cursor-pointer mt-1 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isProcessing
              ? SUMMARY_LOADING_MESSAGES[loadingStepIndex]
              : 'Summarize Transcript'}
          </button>
        </section>

        {/* Right Column (7 cols): Readable Summary Result */}
        <section className="lg:col-span-7 bg-[#1C202A] border border-[#292E39] rounded-xl flex flex-col shadow-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#292E39] flex flex-wrap items-center justify-between gap-3 bg-[#171A22]/70">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="material-symbols-outlined text-[#2878FF] text-[20px]">
                auto_stories
              </span>
              <h2 className="text-base font-semibold text-white">
                Summary: {format}
              </h2>
              {currentSummary?.chunked && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#001945] border border-[#2878FF]/30 text-[#568DFF] font-mono">
                  {currentSummary.chunksProcessed} parts
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!currentSummary}
                onClick={handleCopy}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  copied
                    ? 'bg-[#0D2B20] border-[#25C685] text-[#25C685]'
                    : 'bg-[#0B0D12] border-[#292E39] text-white hover:border-[#3A4150]'
                }`}
              >
                {copied ? 'Copied!' : 'Copy'}
              </button>

              <button
                type="button"
                disabled={!currentSummary}
                onClick={handleDownloadTxt}
                className="px-3 py-1.5 rounded-lg bg-[#0B0D12] border border-[#292E39] text-xs font-medium text-white hover:border-[#3A4150] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Download TXT
              </button>

              <button
                type="button"
                disabled={isProcessing || !currentSummary || isOverLimit}
                onClick={() => runSummarize(true)}
                className="px-3 py-1.5 rounded-lg bg-[#0B0D12] border border-[#292E39] text-xs font-medium text-[#A1A7B3] hover:text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isProcessing ? 'Working...' : 'Regenerate'}
              </button>
            </div>
          </div>

          {/* Dynamic Format Output Content */}
          <div className="p-6 flex flex-col gap-4 text-sm sm:text-base text-white leading-relaxed">
            {isProcessing && !currentSummary ? (
              <div className="bg-[#0B0D12] p-5 rounded-lg border border-[#292E39] text-sm text-[#A1A7B3] flex items-center gap-3">
                <span className="material-symbols-outlined text-[18px] text-[#568DFF] animate-spin">
                  progress_activity
                </span>
                <span>{SUMMARY_LOADING_MESSAGES[loadingStepIndex]}</span>
              </div>
            ) : !currentSummary ? (
              <div className="bg-[#0B0D12] p-5 rounded-lg border border-[#292E39] text-sm text-[#A1A7B3] leading-relaxed">
                Paste a transcript in the left panel (or send one from{' '}
                <Link to="/tools/transcript-generator/" className="text-[#568DFF] hover:underline">
                  Transcript Generator
                </Link>
                ) and click <strong className="text-white">Summarize Transcript</strong> to generate all five summary modes in one pass.
              </div>
            ) : (
              <>
                <div className="bg-[#0B0D12] px-4 py-3 rounded-lg border border-[#292E39] text-xs">
                  <span className="text-[#568DFF] font-semibold uppercase tracking-wider mr-2">
                    Central Subject:
                  </span>
                  <span className="text-[#D4D8E1]">{currentSummary.centralSubject}</span>
                </div>

                {format === 'Key Points' && (
                  <ul className="flex flex-col gap-3">
                    {currentSummary.keyPoints.map((point, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-3 bg-[#0B0D12] p-3.5 rounded-lg border border-[#292E39]"
                      >
                        <span className="material-symbols-outlined text-[#25C685] text-[18px] shrink-0 pt-0.5">
                          check
                        </span>
                        <p className="text-sm text-white leading-relaxed">{point}</p>
                      </li>
                    ))}
                  </ul>
                )}

                {format === 'Short' && (
                  <div className="bg-[#0B0D12] p-5 rounded-lg border border-[#292E39] text-sm text-[#A1A7B3] leading-relaxed">
                    <span className="text-xs font-mono text-[#568DFF] block mb-2 font-semibold uppercase tracking-wider">
                      Quick TL;DR
                    </span>
                    <p className="text-white text-base leading-relaxed">
                      {currentSummary.short}
                    </p>
                  </div>
                )}

                {format === 'Detailed' && (
                  <div className="flex flex-col gap-3">
                    {currentSummary.detailed.map((section, idx) => (
                      <div
                        key={idx}
                        className="bg-[#0B0D12] p-4 rounded-lg border border-[#292E39] text-sm leading-relaxed flex flex-col gap-1.5"
                      >
                        <h3 className="text-sm font-semibold text-white">{section.heading}</h3>
                        <p className="text-[#A1A7B3]">{section.content}</p>
                      </div>
                    ))}
                  </div>
                )}

                {format === 'Takeaways' && (
                  <ul className="flex flex-col gap-3">
                    {currentSummary.takeaways.map((item, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-3 bg-[#0B0D12] p-3.5 rounded-lg border border-[#292E39]"
                      >
                        <span className="material-symbols-outlined text-[#2878FF] text-[18px] shrink-0 pt-0.5">
                          lightbulb
                        </span>
                        <span className="text-sm text-white font-medium">{item}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {format === 'Chapters' && (
                  <div className="flex flex-col gap-2.5">
                    {!currentSummary.timestampsAvailable && (
                      <div className="flex items-start gap-2 text-[11px] text-[#A1A7B3] bg-[#0B0D12] border border-[#292E39] rounded-lg px-3 py-2">
                        <span className="material-symbols-outlined text-[15px] text-[#FFB547] shrink-0 pt-0.5">
                          info
                        </span>
                        <span>
                          No timestamps were included in the source transcript, so sections are ordered sequentially without invented timecodes.
                        </span>
                      </div>
                    )}
                    {currentSummary.chapters.map((ch, idx) => (
                      <div
                        key={idx}
                        className="bg-[#0B0D12] border border-[#292E39] p-3.5 rounded-lg flex items-start gap-3.5"
                      >
                        <span className="font-mono text-xs text-[#568DFF] bg-[#001945] px-2 py-0.5 rounded border border-[#2878FF]/30 shrink-0">
                          {ch.timestamp ? ch.timestamp : `Part ${idx + 1}`}
                        </span>
                        <div>
                          <h3 className="text-sm font-semibold text-white">{ch.title}</h3>
                          <p className="text-xs text-[#A1A7B3] mt-0.5">{ch.description}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      </div>

      {/* 4. Transcript Processing Guide & Connected Workflow */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-[#292E39]">
        <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3">
          <h2 className="text-base font-semibold text-white">
            5 Summary Modes &amp; Automatic Long-Transcript Chunking
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            Paste between 30 and 48,000 characters of transcript text to generate <strong className="text-white">Key Points</strong>, a quick <strong className="text-white">Short TL;DR</strong>, <strong className="text-white">Detailed</strong> topic sections, actionable <strong className="text-white">Takeaways</strong>, and <strong className="text-white">Chapters</strong> in one pass. Inputs longer than 12,000 characters are split cleanly at line boundaries into up to 5 ordered sections without dropping content.
          </p>
        </div>

        <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3">
          <h2 className="text-base font-semibold text-white">
            Honest Timecodes &amp; Reference URL Behavior
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            The optional Video URL box stores a reference link only—it does not download video audio by itself. When your pasted transcript includes <span className="font-mono text-white">[mm:ss]</span> cues (such as a handoff from Transcript Generator), Chapters preserve those exact timestamps; otherwise sections appear as <strong className="text-white">Part 1, Part 2</strong> without invented timecodes.
          </p>
        </div>
      </section>

      <section className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-sm sm:text-base font-semibold text-white">Connect Your Next Step</h2>
          <p className="text-xs text-[#A1A7B3]">
            Turn your summary takeaways into fresh video titles, descriptions, or search tags.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold">
          <Link
            to="/tools/transcript-generator/"
            className="px-3.5 py-2 rounded-lg bg-[#1C202A] border border-[#292E39] hover:border-[#2878FF] text-white transition-colors"
          >
            Transcript Generator →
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
        heading="YouTube Transcript Summarizer FAQs"
        faqs={TRANSCRIPT_SUMMARIZER_FAQS}
      />
    </div>
  );
};
