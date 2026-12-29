import { CreatorTool, ToolId } from '../types/index.ts';

export const TOOLS_REGISTRY: CreatorTool[] = [
  {
    id: 'transcript-generator',
    name: 'YouTube Transcript Generator',
    shortName: 'Transcript Generator',
    description: 'Transcribe spoken words from public YouTube videos and Shorts with [mm:ss] timestamps and TXT, SRT, or VTT export.',
    category: 'Extractors',
    icon: 'subtitles',
    path: '/tools/transcript-generator/',
    badge: 'Popular',
    popular: true,
  },
  {
    id: 'thumbnail-downloader',
    name: 'YouTube Thumbnail Downloader',
    shortName: 'Thumbnail Downloader',
    description: 'Verify real dimensions, filter 120×90 placeholders, and download YouTube thumbnails up to 1280×720 MaxRes HD.',
    category: 'Extractors',
    icon: 'image',
    path: '/tools/thumbnail-downloader/',
    badge: 'Fast',
    popular: true,
  },
  {
    id: 'tags-extractor',
    name: 'Tags Extractor & Generator',
    shortName: 'Tags Extractor',
    description: 'Extract public video tags from existing URLs or generate categorized SEO tags within YouTube Studio’s 500-character budget.',
    category: 'Optimization',
    icon: 'sell',
    path: '/tools/tags-extractor/',
    badge: 'Dual Mode',
    popular: true,
  },
  {
    id: 'title-description',
    name: 'Title & Description Generator',
    shortName: 'Title & Description',
    description: 'Draft 10 strategy-backed YouTube title angles, grounded video descriptions, and hashtags tailored to your audience.',
    category: 'Generation',
    icon: 'edit_note',
    path: '/tools/title-description-generator/',
    badge: 'AI Assisted',
    popular: true,
  },
  {
    id: 'transcript-summarizer',
    name: 'Transcript Summarizer',
    shortName: 'Summarizer',
    description: 'Condense transcripts up to 48,000 characters into Key Points, Short TL;DR, Detailed sections, Takeaways, and Chapters.',
    category: 'Optimization',
    icon: 'auto_stories',
    path: '/tools/transcript-summarizer/',
    badge: 'Creator Favorite',
    popular: true,
  },
];

export function getToolPath(id: ToolId): string {
  const tool = TOOLS_REGISTRY.find((t) => t.id === id);
  return tool ? tool.path : '/tools/';
}

export function getToolByPath(path: string): CreatorTool | undefined {
  const normalized = path.replace(/\/+$/, '');
  return TOOLS_REGISTRY.find(
    (t) =>
      t.path.replace(/\/+$/, '') === normalized ||
      (t.id === 'title-description' && normalized === '/tools/title-description')
  );
}
