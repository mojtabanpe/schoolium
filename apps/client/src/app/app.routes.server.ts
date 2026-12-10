import { RenderMode, ServerRoute } from '@angular/ssr';
import { CONTENT_PAGES } from './content/pages.generated';

/**
 * Static prerender routes for `apps/client` (`outputMode: static`):
 * - `/` is the public indexable landing page rendered to static HTML.
 * - `/404` is prerendered with `noindex, nofollow` so nginx can serve it as
 *   `error_page 404 /404/index.html` with a true HTTP 404 status.
 * - `/privacy` is the public privacy policy (also used by the app stores).
 * - `/blog`, `/blog/:slug`, `/lp/:slug` are prerendered from content/**.md
 *   (see scripts/generate-content.mjs).
 * - `/login` and unknown client paths stay client-rendered.
 */
export const serverRoutes: ServerRoute[] = [
  { path: '', renderMode: RenderMode.Prerender },
  { path: '404', renderMode: RenderMode.Prerender },
  { path: 'login', renderMode: RenderMode.Prerender },
  { path: 'privacy', renderMode: RenderMode.Prerender },
  { path: 'blog', renderMode: RenderMode.Prerender },
  {
    path: 'blog/:slug',
    renderMode: RenderMode.Prerender,
    getPrerenderParams: async () =>
      CONTENT_PAGES.filter((p) => p.kind === 'blog').map((p) => ({
        slug: p.slug,
      })),
  },
  {
    path: 'lp/:slug',
    renderMode: RenderMode.Prerender,
    getPrerenderParams: async () =>
      CONTENT_PAGES.filter((p) => p.kind === 'lp').map((p) => ({
        slug: p.slug,
      })),
  },
  { path: '**', renderMode: RenderMode.Client },
];
