export interface FaqItem {
  q: string;
  a: string;
}

export const VIDFORGE_FAQS: FaqItem[] = [
  {
    q: "Why can't a transcript be retrieved for some videos?",
    a: "Transcripts require accessible public captions (manual subtitles uploaded by the creator or YouTube's auto-generated speech recognition). If a creator explicitly disabled captions, or if the video is unlisted/private, captions cannot be retrieved.",
  },
  {
    q: "How are my favourites and recent tools saved?",
    a: "VidForge stores your pinned favourites and recently used tool timestamps strictly in your browser's localStorage. This means your personal quickbar stays preserved across visits without requiring an account or cookie tracking.",
  },
  {
    q: "Which thumbnail resolution should I download?",
    a: "We recommend HD MaxRes (1280×720) whenever available for the cleanest resolution. If a video was uploaded in standard definition or without an HD custom thumbnail, select Standard Definition (SD 640×480) or High Quality (HQ 480×360).",
  },
  {
    q: "Does VidForge guarantee YouTube search rankings or CTR?",
    a: "No tool can guarantee algorithm rankings or click-through rates. VidForge provides tested hook formulas, structured description templates, and SEO tags to help you draft higher-quality metadata faster.",
  },
  {
    q: "What subtitle formats can I export?",
    a: "VidForge exports retrieved transcripts in Plain Text (.txt), SubRip Subtitle (.srt), and WebVTT (.vtt). SRT and VTT exports are enabled whenever genuine timestamp segments are available in the transcript.",
  },
  {
    q: "Is VidForge affiliated with YouTube?",
    a: "No. VidForge is an independent third-party platform built for digital creators. It is not affiliated with, sponsored by, or endorsed by YouTube or Google LLC.",
  },
];
