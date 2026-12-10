import { RenderMode, ServerRoute } from '@angular/ssr';
import { CONTENT_PAGES } from './content/pages.generated';

/**
 * Static prerender routes for `apps/client` (`outputMode: static`):
 * - `/` is the public indexable landing page rendered to static HTML.
 * - `/404` is prerendered with `noindex, nofollow` so nginx can serve it as
 *   `error_page 404 /404/index.html` with a true HTTP 404 status.
 * - `/privacy` is the public privacy policy (also used by the app stores).
 * - every page in content/*.md (keyword pages and `/blog/*`) plus `/blog`
 *   are prerendered
 *   (see scripts/generate-content.mjs).
 * - `/login` and unknown client paths stay client-rendered.
 */
export const serverRoutes: ServerRoute[] = [
  { path: '', renderMode: RenderMode.Prerender },
  { path: '404', renderMode: RenderMode.Prerender },
  { path: 'login', renderMode: RenderMode.Prerender },
  { path: 'privacy', renderMode: RenderMode.Prerender },
  { path: 'blog', renderMode: RenderMode.Prerender },
  ...CONTENT_PAGES.map((p): ServerRoute => ({
    path: p.path.slice(1),
    renderMode: RenderMode.Prerender,
  })),
  { path: '**', renderMode: RenderMode.Client },
];
