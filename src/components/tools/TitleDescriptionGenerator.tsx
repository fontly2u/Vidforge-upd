import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ViewState } from '../../types/index.ts';
import { sanitizeUserFacingError } from '../../utils/sanitizeMessage.ts';
import { TITLE_DESCRIPTION_FAQS } from '../../data/faqs.ts';
import { ToolFaqList } from './ToolFaqList.tsx';

interface TitleDescriptionGeneratorProps {
  onNavigate?: (view: ViewState) => void;
  isFavorite: boolean;
  onToggleFavorite: () => void;
}

interface ContentAnalysis {
  centralSubject: string;
  mainMessage: string;
  keyValue: string;
  intendedAudience: string;
  searchIntent: string;
  clickReason: string;
  relevantKeywords: string[];
  angle: string;
}

interface TitleIdea {
  title: string;
  strategy: string;
  explanation: string;
}

interface GenerateResponse {
  analysis: ContentAnalysis;
  titles: TitleIdea[];
  description: string;
  hashtags: string[];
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

export const TitleDescriptionGenerator: React.FC<TitleDescriptionGeneratorProps> = ({
  isFavorite,
  onToggleFavorite,
}) => {
  const [topic, setTopic] = useState('');
  const [summary, setSummary] = useState('');
  const [audience, setAudience] = useState('');
  const [category, setCategory] = useState('Tutorial / How-To');
  const [tone, setTone] = useState('Clear & Practical');
  const [keywords, setKeywords] = useState('');

  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<ContentAnalysis | null>(null);
  const [titles, setTitles] = useState<TitleIdea[]>([]);
  const [description, setDescription] = useState('');
  const [hashtags, setHashtags] = useState<string[]>([]);

  const [copiedTitleIdx, setCopiedTitleIdx] = useState<number | null>(null);
  const [copiedDesc, setCopiedDesc] = useState(false);
  const [copiedTag, setCopiedTag] = useState<string | null>(null);

  const runGeneration = async (regenerate: boolean) => {
    if (isGenerating) return;

    const cleanTopic = topic.trim();
    const cleanSummary = summary.trim();
    const cleanAudience = audience.trim();

    if (cleanTopic.length < 3) {
      setErrorMessage('Please enter a video topic (at least 3 characters).');
      return;
    }
    if (cleanSummary.length < 10) {
      setErrorMessage('Please enter a brief video summary or key takeaways (at least 10 characters).');
      return;
    }
    if (cleanAudience.length < 2) {
      setErrorMessage('Please specify a target audience.');
      return;
    }

    setIsGenerating(true);
    setErrorMessage(null);
    setCopiedTitleIdx(null);
    setCopiedDesc(false);

    try {
      const response = await fetch('/api/generate-title-description', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          topic: cleanTopic,
          summary: cleanSummary,
          audience: cleanAudience,
          category,
          tone,
          keywords: keywords.trim(),
          regenerate,
          avoidTitles: regenerate ? titles.map((t) => t.title) : [],
        }),
      });

      let payload: GenerateResponse & ApiErrorResponse;
      try {
        payload = (await response.json()) as GenerateResponse & ApiErrorResponse;
      } catch {
        setErrorMessage('Received an unexpected response from the server. Please try again.');
        return;
      }

      if (!response.ok) {
        setErrorMessage(
          sanitizeUserFacingError(
            payload?.error?.message ||
              'Unable to generate titles and description right now. Please try again.'
          )
        );
        return;
      }

      if (
        !payload ||
        !Array.isArray(payload.titles) ||
        payload.titles.length !== 10 ||
        typeof payload.description !== 'string'
      ) {
        setErrorMessage('The server returned an incomplete response. Please try generating again.');
        return;
      }

      setAnalysis(payload.analysis || null);
      setTitles(payload.titles);
      setDescription(payload.description);
      setHashtags(Array.isArray(payload.hashtags) ? payload.hashtags : []);
    } catch {
      setErrorMessage(
        'Network error while contacting the server. Check your connection and try again.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const copyTitle = (text: string, idx: number) => {
    navigator.clipboard.writeText(text);
    setCopiedTitleIdx(idx);
    setTimeout(() => setCopiedTitleIdx(null), 1500);
  };

  const copyDescription = () => {
    if (!description.trim()) return;
    navigator.clipboard.writeText(description);
    setCopiedDesc(true);
    setTimeout(() => setCopiedDesc(false), 2000);
  };

  const copyHashtag = (tag: string) => {
    navigator.clipboard.writeText(tag);
    setCopiedTag(tag);
    setTimeout(() => setCopiedTag(null), 1500);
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
        <span className="text-white font-medium">Title &amp; Description Generator</span>
      </nav>

      {/* 2. Tool Title & Intro */}
      <section className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1.5 max-w-2xl">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-headline">
              YouTube Title &amp; Description Generator
            </h1>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#2878FF]/15 text-[#568DFF] border border-[#2878FF]/30 font-medium">
              AI-Powered Angles
            </span>
          </div>
          <p className="text-sm sm:text-base text-[#A1A7B3]">
            Analyze your video details to draft 10 distinct title strategies, a grounded YouTube description, and relevant hashtags.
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

      {/* 3. Input Form + Results Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column (5 cols): Parameter Input Form */}
        <section className="lg:col-span-5 bg-[#171A22] border border-[#292E39] rounded-xl p-5 sm:p-6 flex flex-col gap-4 shadow-xl">
          <h2 className="text-base font-semibold text-white border-b border-[#292E39] pb-3">
            Video Parameters
          </h2>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-white">Video topic</span>
            <input
              type="text"
              value={topic}
              maxLength={200}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. DaVinci Resolve color grading for beginners"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white text-sm focus:border-[#2878FF] focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-white">Video summary or key takeaways</span>
            <textarea
              rows={4}
              value={summary}
              maxLength={2500}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Describe what actually happens in the video, key steps, or real chapter timestamps (if you have them)..."
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white text-sm focus:border-[#2878FF] focus:outline-none resize-y"
            />
            <span className="text-[11px] text-[#A1A7B3]">
              Only real timestamps included here will appear in the description.
            </span>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-white">Target audience</span>
              <input
                type="text"
                value={audience}
                maxLength={160}
                onChange={(e) => setAudience(e.target.value)}
                placeholder="e.g. Solo YouTubers"
                className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white text-sm focus:border-[#2878FF] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-white">Content category</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white text-sm focus:border-[#2878FF] focus:outline-none cursor-pointer"
              >
                <option value="Tutorial / How-To">Tutorial / How-To</option>
                <option value="Gear Review">Gear Review</option>
                <option value="Educational">Educational</option>
                <option value="Case Study">Case Study</option>
                <option value="Opinion / Commentary">Opinion / Commentary</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-white">Desired tone</span>
              <select
                value={tone}
                onChange={(e) => setTone(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white text-sm focus:border-[#2878FF] focus:outline-none cursor-pointer"
              >
                <option value="Clear & Practical">Clear &amp; Practical</option>
                <option value="Curious">Curious</option>
                <option value="Direct">Direct</option>
                <option value="Urgent">Urgent</option>
                <option value="High Energy">High Energy</option>
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-white">Optional keywords</span>
              <input
                type="text"
                value={keywords}
                maxLength={400}
                onChange={(e) => setKeywords(e.target.value)}
                placeholder="e.g. log footage, waveforms"
                className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white text-sm focus:border-[#2878FF] focus:outline-none"
              />
            </label>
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
            disabled={isGenerating}
            onClick={() => runGeneration(false)}
            className="w-full min-h-[44px] rounded-lg bg-[#2878FF] hover:bg-[#568DFF] text-[#0B0D12] font-semibold text-sm transition-colors cursor-pointer mt-1 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isGenerating ? 'Analyzing & Generating...' : 'Generate Titles & Description'}
          </button>
        </section>

        {/* Right Column (7 cols): Comparison Results */}
        <section className="lg:col-span-7 flex flex-col gap-5">
          {/* Content Analysis Summary (shown after generation) */}
          {analysis && (
            <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 flex flex-col gap-3 shadow-xl">
              <div className="flex items-center justify-between gap-2 flex-wrap border-b border-[#292E39] pb-2.5">
                <h2 className="text-sm font-bold text-white font-headline">
                  Content Analysis
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="bg-[#0B0D12] border border-[#292E39] rounded-lg p-3">
                  <span className="text-[#568DFF] font-semibold block mb-1">Central Subject</span>
                  <p className="text-[#D4D8E1] leading-relaxed">{analysis.centralSubject}</p>
                </div>
                <div className="bg-[#0B0D12] border border-[#292E39] rounded-lg p-3">
                  <span className="text-[#568DFF] font-semibold block mb-1">Main Message</span>
                  <p className="text-[#D4D8E1] leading-relaxed">{analysis.mainMessage}</p>
                </div>
                <div className="bg-[#0B0D12] border border-[#292E39] rounded-lg p-3">
                  <span className="text-[#568DFF] font-semibold block mb-1">Viewer Search Intent</span>
                  <p className="text-[#D4D8E1] leading-relaxed">{analysis.searchIntent}</p>
                </div>
                <div className="bg-[#0B0D12] border border-[#292E39] rounded-lg p-3">
                  <span className="text-[#568DFF] font-semibold block mb-1">Positioning Angle</span>
                  <p className="text-[#D4D8E1] leading-relaxed">{analysis.angle}</p>
                </div>
              </div>
              {analysis.relevantKeywords.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] text-[#A1A7B3] mr-1">Target phrases:</span>
                  {analysis.relevantKeywords.map((kw, idx) => (
                    <span
                      key={`${kw}-${idx}`}
                      className="text-[11px] px-2 py-0.5 rounded bg-[#0B0D12] border border-[#292E39] text-[#A1A7B3]"
                    >
                      {kw}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Title Suggestions */}
          <div className="bg-[#1C202A] border border-[#292E39] rounded-xl p-5 sm:p-6 flex flex-col gap-4 shadow-xl">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-bold text-white font-headline">
                Title Suggestions {titles.length > 0 ? `(${titles.length})` : ''}
              </h2>
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => runGeneration(titles.length > 0)}
                className="text-xs font-medium text-[#568DFF] hover:text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isGenerating ? 'Generating...' : titles.length > 0 ? 'Regenerate Angles' : 'Generate Angles'}
              </button>
            </div>

            {isGenerating && titles.length === 0 ? (
              <div className="bg-[#0B0D12] border border-[#292E39] rounded-lg p-5 text-xs sm:text-sm text-[#A1A7B3]">
                Analyzing your video summary, audience, and tone to craft 10 distinct title strategies...
              </div>
            ) : titles.length === 0 ? (
              <div className="bg-[#0B0D12] border border-[#292E39] rounded-lg p-5 text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
                Fill in your video parameters and click{' '}
                <strong className="text-white">Generate Titles &amp; Description</strong> to receive 10 original, strategy-explained titles tailored to your audience and tone.
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {titles.map((item, idx) => (
                  <div
                    key={`${item.title}-${idx}`}
                    className="bg-[#0B0D12] border border-[#292E39] rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 group hover:border-[#3A4150] transition-colors"
                  >
                    <div className="flex flex-col gap-1.5 flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] px-2 py-0.5 rounded bg-[#171A22] text-[#568DFF] border border-[#292E39] font-mono">
                          {item.strategy}
                        </span>
                        <span className="text-[11px] text-[#A1A7B3] font-mono">
                          {item.title.length} chars
                        </span>
                      </div>
                      <span className="text-sm font-medium text-white leading-snug">
                        {item.title}
                      </span>
                      <span className="text-[11px] text-[#A1A7B3] leading-relaxed">
                        {item.explanation}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => copyTitle(item.title, idx)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
                        copiedTitleIdx === idx
                          ? 'bg-[#0D2B20] border-[#25C685] text-[#25C685]'
                          : 'bg-[#1C202A] border-[#292E39] text-white hover:border-[#3A4150]'
                      }`}
                    >
                      {copiedTitleIdx === idx ? 'Copied!' : 'Copy'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Description & Hashtags Card */}
          <div className="bg-[#1C202A] border border-[#292E39] rounded-xl p-5 sm:p-6 flex flex-col gap-4 shadow-xl">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-bold text-white font-headline">
                Structured Description &amp; Hashtags
              </h2>
              <button
                type="button"
                disabled={!description.trim()}
                onClick={copyDescription}
                className={`px-3.5 py-1.5 rounded-lg border font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  copiedDesc
                    ? 'bg-[#0D2B20] border-[#25C685] text-[#25C685]'
                    : 'bg-[#2878FF] hover:bg-[#568DFF] text-[#0B0D12] border-transparent'
                }`}
              >
                {copiedDesc ? 'Copied Description!' : 'Copy Description'}
              </button>
            </div>

            <textarea
              rows={9}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Your grounded, ready-to-paste YouTube description will appear here after generation. No invented timestamps, links, or claims."
              aria-label="Editable video description"
              className="w-full p-3.5 rounded-lg bg-[#0B0D12] border border-[#292E39] text-white placeholder-[#A1A7B3] text-xs sm:text-sm leading-relaxed focus:border-[#2878FF] focus:outline-none font-mono"
            />

            {hashtags.length > 0 && (
              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold text-white">Suggested Hashtags</span>
                <div className="flex flex-wrap gap-2">
                  {hashtags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => copyHashtag(tag)}
                      title="Click to copy hashtag"
                      className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                        copiedTag === tag
                          ? 'bg-[#0D2B20] border-[#25C685] text-[#25C685]'
                          : 'bg-[#0B0D12] border-[#292E39] text-[#568DFF] hover:border-[#2878FF]'
                      }`}
                    >
                      {copiedTag === tag ? `Copied ${tag}` : tag}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Next Step Box */}
          <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-4 flex items-center justify-between gap-4">
            <div>
              <span className="text-xs font-semibold text-[#568DFF]">Next Step</span>
              <p className="text-sm text-white">Need matching search tags for this video?</p>
            </div>
            <Link
              to="/tools/tags-extractor/"
              className="px-4 py-2 rounded-lg bg-[#1C202A] hover:bg-[#222734] border border-[#292E39] text-xs font-semibold text-white whitespace-nowrap cursor-pointer transition-colors inline-block"
            >
              Open Tags Generator →
            </Link>
          </div>
        </section>
      </div>

      {/* 4. Title Strategy Guide, Grounded Descriptions & Workflow */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-[#292E39]">
        <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3">
          <h2 className="text-base font-semibold text-white">
            10 Title Strategies &amp; Character Length Guide
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            Every generation analyzes your subject, viewer search intent, and positioning angle before drafting 10 distinct options—including <strong className="text-white">Curiosity</strong>, <strong className="text-white">Educational Value</strong>, <strong className="text-white">Problem &amp; Solution</strong>, <strong className="text-white">Comparison</strong>, <strong className="text-white">Practical Tutorial</strong>, and <strong className="text-white">Search-Focused</strong>. Watch the live character counter to keep key words visible before mobile truncation (~55–65 characters).
          </p>
        </div>

        <div className="bg-[#171A22] border border-[#292E39] rounded-xl p-6 flex flex-col gap-3">
          <h2 className="text-base font-semibold text-white">
            Grounded Descriptions Without Invented Links
          </h2>
          <p className="text-xs sm:text-sm text-[#A1A7B3] leading-relaxed">
            Your generated description and 3–8 hashtags reflect only the topic, summary, keywords, and timestamps you supply—never fabricated sponsor links or chapter timecodes. Tip: paste key takeaways or chapters from{' '}
            <Link to="/tools/transcript-summarizer/" className="text-[#568DFF] hover:underline">
              Transcript Summarizer
            </Link>{' '}
            into the summary field when optimizing an existing upload.
          </p>
        </div>
      </section>

      <section className="bg-[#171A22] border border-[#292E39] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-sm sm:text-base font-semibold text-white">Explore Connected Packaging Tools</h2>
          <p className="text-xs text-[#A1A7B3]">
            Extract reference transcripts, generate matching Studio tags, or verify thumbnail clarity.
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
            to="/tools/transcript-summarizer/"
            className="px-3.5 py-2 rounded-lg bg-[#1C202A] border border-[#292E39] hover:border-[#2878FF] text-white transition-colors"
          >
            Transcript Summarizer →
          </Link>
          <Link
            to="/tools/tags-extractor/"
            className="px-3.5 py-2 rounded-lg bg-[#1C202A] border border-[#292E39] hover:border-[#2878FF] text-white transition-colors"
          >
            Tags Extractor →
          </Link>
          <Link
            to="/tools/thumbnail-downloader/"
            className="px-3.5 py-2 rounded-lg bg-[#1C202A] border border-[#292E39] hover:border-[#2878FF] text-white transition-colors"
          >
            Thumbnail Downloader →
          </Link>
        </div>
      </section>

      <ToolFaqList
        heading="Title & Description Generator FAQs"
        faqs={TITLE_DESCRIPTION_FAQS}
      />
    </div>
  );
};
