import React from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { App } from './App.tsx';
import { BlogDataProvider, BlogInitialData } from './components/blog/BlogDataContext.tsx';

export {
  DEFAULT_SITE_URL,
  INDEXABLE_ROUTES,
  SEARCH_SEO,
  NOT_FOUND_SEO,
  buildAbsoluteUrl,
  getSeoForPath,
  normalizeSiteUrl,
  renderHeadTags,
} from './data/seo.ts';

export { buildArticleJsonLd } from './utils/seoValidation.ts';

export function render(url: string, blogInitialData: BlogInitialData | null = null): string {
  return renderToString(
    <React.StrictMode>
      <StaticRouter location={url}>
        <BlogDataProvider value={blogInitialData}>
          <App />
        </BlogDataProvider>
      </StaticRouter>
    </React.StrictMode>
  );
}
