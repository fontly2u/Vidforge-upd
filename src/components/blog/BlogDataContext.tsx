import React, { createContext, useContext } from 'react';
import { ArticleRecord, AuthorRecord, CategoryRecord, TagRecord } from '../../data/cmsTypes.ts';

export interface BlogInitialData {
  articles?: ArticleRecord[];
  article?: ArticleRecord | null;
  categories?: CategoryRecord[];
  tags?: TagRecord[];
  authors?: AuthorRecord[];
}

const BlogDataContext = createContext<BlogInitialData | null>(null);

export const BlogDataProvider: React.FC<{ value: BlogInitialData | null; children: React.ReactNode }> = ({
  value,
  children,
}) => <BlogDataContext.Provider value={value}>{children}</BlogDataContext.Provider>;

export function useBlogInitialData(): BlogInitialData | null {
  return useContext(BlogDataContext);
}
