export type ToolId = 
  | 'transcript-generator'
  | 'thumbnail-downloader'
  | 'tags-extractor'
  | 'title-description'
  | 'transcript-summarizer';

export type ToolCategory = 'All' | 'Extractors' | 'Optimization' | 'Generation' | 'Creative';

export interface CreatorTool {
  id: ToolId;
  name: string;
  shortName: string;
  description: string;
  category: 'Extractors' | 'Optimization' | 'Generation' | 'Creative';
  icon: string;
  path: string;
  badge?: string;
  popular?: boolean;
}

export type ViewState = 
  | 'home'
  | 'all-tools'
  | ToolId
  | 'about'
  | 'help'
  | 'privacy'
  | 'search';

export interface TranscriptLine {
  timecode: string;
  seconds: number;
  text: string;
}
