export interface FaqItem {
  q: string;
  a: string;
  toolPath?: string;
  toolLabel?: string;
}

export const TRANSCRIPT_GENERATOR_FAQS: FaqItem[] = [
  {
    q: 'How does VidForge generate transcripts from YouTube videos?',
    a: 'VidForge transcribes spoken words directly from public YouTube videos (standard watch URLs, Shorts, youtu.be, embed, and live links) and streams back verbatim segments with [mm:ss] timestamps—no summaries or commentary added.',
  },
  {
    q: 'Can I paste an 11-character video ID instead of a full URL?',
    a: 'No. Transcript Generator requires a full youtube.com or youtu.be video link (such as https://www.youtube.com/watch?v=... or https://youtube.com/shorts/...). Bare 11-character video IDs are accepted by Thumbnail Downloader and Tags Extractor, not Transcript Generator.',
  },
  {
    q: 'What is the difference between TXT, SRT, and VTT exports?',
    a: 'TXT downloads plain spoken text (with or without [mm:ss] timestamps) for reading or summarizing. SRT (SubRip) and VTT (WebVTT) include timed cue ranges for video editors like Premiere Pro or DaVinci Resolve and HTML5 web players, and are enabled whenever timestamps are returned.',
  },
  {
    q: 'Why might a video fail to transcribe or return no spoken words?',
    a: 'Private, deleted, age-restricted, or geo-restricted videos cannot be accessed. Videos without spoken dialogue (such as purely instrumental music) will report that no spoken words were detected.',
  },
];

export const THUMBNAIL_DOWNLOADER_FAQS: FaqItem[] = [
  {
    q: 'Why is 1280×720 HD MaxRes unavailable for some YouTube videos?',
    a: 'YouTube only serves maxresdefault.jpg (1280×720) when the creator uploaded a high-resolution custom thumbnail or HD video. Otherwise YouTube returns a 120×90 gray placeholder image, which VidForge detects and marks unavailable instead of letting you save a fake HD file.',
  },
  {
    q: 'Which thumbnail sizes can VidForge verify and download?',
    a: 'VidForge checks four official YouTube JPEG tiers: MaxRes (1280×720), Standard Definition (SD 640×480), High Quality (HQ 480×360), and Medium Quality (MQ 320×180), displaying exact pixel dimensions and file size for each valid image.',
  },
  {
    q: 'Does it work with YouTube Shorts links and bare video IDs?',
    a: 'Yes. Paste any standard watch link, youtu.be short link, Shorts URL, embed/live link, or an 11-character YouTube video ID to inspect and save available thumbnails.',
  },
];

export const TAGS_EXTRACTOR_FAQS: FaqItem[] = [
  {
    q: 'Why do some YouTube videos show zero extracted public tags?',
    a: 'Tags are optional in YouTube Studio, and many creators leave the tag field empty. When YouTube Data API v3 returns no public tags for a video, VidForge reports that honestly instead of inventing tags.',
  },
  {
    q: 'What is the difference between Mode A (Extract) and Mode B (Generate)?',
    a: 'Mode A reads live public metadata (title, channel, description, and creator tags) for any public YouTube video URL or 11-character ID. Mode B generates fresh Primary, Supporting, and Long-tail tag ideas from your topic and optional working title.',
  },
  {
    q: 'How does the 500-character YouTube Studio tag budget work?',
    a: 'YouTube limits the video tags box in YouTube Studio to 500 characters total. Mode B filters out generic spam terms and counts comma-separated characters automatically so you can copy and paste the list directly.',
  },
];

export const TITLE_DESCRIPTION_FAQS: FaqItem[] = [
  {
    q: 'Why does VidForge generate 10 different title strategies?',
    a: 'Different viewers click for different reasons. Generating 10 distinct angles—such as Curiosity, Practical Tutorial, Problem & Solution, Comparison, and Search-Focused—lets you compare hooks and character lengths before publishing.',
  },
  {
    q: 'Why do title character counts matter on YouTube?',
    a: 'Long titles often truncate in YouTube Search, Suggested feeds, and mobile cards. Reviewing character counts helps you front-load the core promise within the first 55–65 characters.',
  },
  {
    q: 'Will the description generator invent chapter timestamps or links?',
    a: 'No. VidForge only formats timestamps and URLs that you explicitly provide in your video summary, and never fabricates sponsors, social handles, or placeholder links.',
  },
];

export const TRANSCRIPT_SUMMARIZER_FAQS: FaqItem[] = [
  {
    q: 'Can I paste a YouTube URL alone into Transcript Summarizer?',
    a: 'No—the optional Video URL field is stored for reference only and does not fetch a video directly. Paste transcript text (30 to 48,000 characters), or extract the transcript in YouTube Transcript Generator first and click Send to Transcript Summarizer.',
  },
  {
    q: 'What happens with long transcripts over 12,000 characters?',
    a: 'Transcripts between 12,001 and 48,000 characters are automatically split on line boundaries into up to 5 ordered sections, analyzed sequentially, and combined without silently dropping text. Inputs above 48,000 characters must be split into smaller parts.',
  },
  {
    q: 'Why do Chapters sometimes show "Part 1, Part 2" instead of timestamps?',
    a: 'VidForge only outputs chapter timecodes that already exist in your source transcript. When plain text without timestamps is submitted, chapters are labeled sequentially as Part 1, Part 2, and so on rather than inventing timecodes.',
  },
];

export const VIDFORGE_FAQS: FaqItem[] = [
  {
    q: 'How does VidForge generate transcripts, and why can some videos fail?',
    a: 'YouTube Transcript Generator transcribes spoken dialogue word for word with [mm:ss] timestamps directly from public YouTube video links (watch, Shorts, youtu.be, embed, or live). Full URLs are required rather than bare 11-character IDs, and private, restricted, or purely non-speech videos cannot be transcribed.',
    toolPath: '/tools/transcript-generator/',
    toolLabel: 'Open Transcript Generator',
  },
  {
    q: 'What subtitle and text formats can I export?',
    a: 'Transcript Generator exports Plain Text (.txt) with optional timestamps, SubRip (.srt), and WebVTT (.vtt). SRT and VTT downloads are enabled whenever genuine timestamp segments are returned.',
    toolPath: '/tools/transcript-generator/',
    toolLabel: 'Export TXT / SRT / VTT',
  },
  {
    q: 'Which thumbnail resolution should I download, and why is MaxRes sometimes unavailable?',
    a: 'Choose HD MaxRes (1280×720) when available for the sharpest image. If a video has no 1280×720 thumbnail, YouTube returns a 120×90 placeholder—VidForge detects that placeholder and defaults to the highest real size (such as SD 640×480 or HQ 480×360).',
    toolPath: '/tools/thumbnail-downloader/',
    toolLabel: 'Open Thumbnail Downloader',
  },
  {
    q: 'Why do some videos have zero public tags when extracted?',
    a: 'YouTube creators are not required to add tags, and many skip them. If YouTube Data API v3 returns no public tags for a video, VidForge tells you clearly rather than fabricating tags. You can switch to Mode B to generate categorized tags within YouTube Studio’s 500-character limit.',
    toolPath: '/tools/tags-extractor/',
    toolLabel: 'Open Tags Extractor & Generator',
  },
  {
    q: 'How do I summarize a YouTube video using Transcript Summarizer?',
    a: 'Transcript Summarizer analyzes pasted transcript text (30 to 48,000 characters) and outputs Key Points, Short TL;DR, Detailed sections, Takeaways, and Chapters in one pass. To start from a YouTube URL, run Transcript Generator first and click Send to Transcript Summarizer.',
    toolPath: '/tools/transcript-summarizer/',
    toolLabel: 'Open Transcript Summarizer',
  },
  {
    q: 'Does VidForge invent timestamps or guarantee YouTube rankings and CTR?',
    a: 'No. Neither Transcript Summarizer nor Title & Description Generator invents timestamps or links you did not supply, and no tool can guarantee search rankings, views, or click-through rates.',
    toolPath: '/tools/title-description-generator/',
    toolLabel: 'Open Title & Description Generator',
  },
  {
    q: 'How are my favourites, recents, and API requests handled?',
    a: 'Your pinned favourites and recent tool shortcuts stay inside your browser’s localStorage with zero accounts or login tracking. Live transcript, metadata, and AI generation requests run statelessly on server endpoints without storing user profiles or submitted URLs in a database.',
    toolPath: '/privacy/',
    toolLabel: 'Read Privacy & Legal Notices',
  },
  {
    q: 'Is VidForge affiliated with YouTube or Google LLC?',
    a: 'No. VidForge is an independent third-party platform built for digital creators. It is not affiliated with, sponsored by, or endorsed by YouTube or Google LLC.',
    toolPath: '/about/',
    toolLabel: 'About VidForge',
  },
];
