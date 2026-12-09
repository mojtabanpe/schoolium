import { RenderMode, ServerRoute } from '@angular/ssr';

/**
 * Static prerender routes for `apps/client` (`outputMode: static`):
 * - `/` is the public indexable landing page rendered to static HTML.
 * - `/404` is prerendered with `noindex, nofollow` so nginx can serve it as
 *   `error_page 404 /404/index.html` with a true HTTP 404 status.
 * - `/privacy` is the public privacy policy (also used by the app stores).
 * - `/login` and unknown client paths stay client-rendered.
 */
export const serverRoutes: ServerRoute[] = [
  { path: '', renderMode: RenderMode.Prerender },
  { path: '404', renderMode: RenderMode.Prerender },
  { path: 'login', renderMode: RenderMode.Prerender },
  { path: 'privacy', renderMode: RenderMode.Prerender },
  { path: '**', renderMode: RenderMode.Client },
];
