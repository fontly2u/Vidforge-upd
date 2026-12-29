import { CreatorTool, ToolId } from '../types/index.ts';

export const TOOLS_REGISTRY: CreatorTool[] = [
  {
    id: 'transcript-generator',
    name: 'YouTube Transcript Generator',
    shortName: 'Transcript Generator',
    description: 'Extract timestamped transcripts from public YouTube videos in TXT, SRT, and VTT formats.',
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
    description: 'Preview and download high-resolution video thumbnails up to 1080p MaxRes quality.',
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
    description: 'Extract public video tags from existing URLs or generate optimized SEO tag suggestions.',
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
    description: 'Draft high-CTR video title angles, structured descriptions with timestamps, and hashtags.',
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
    description: 'Condense lengthy transcripts into bulleted key points, core takeaways, or video chapters.',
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
