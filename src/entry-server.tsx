import React from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { App } from './App.tsx';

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

export function render(url: string): string {
  return renderToString(
    <React.StrictMode>
      <StaticRouter location={url}>
        <App />
      </StaticRouter>
    </React.StrictMode>
  );
}
