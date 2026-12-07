import { RenderMode, PrerenderFallback, ServerRoute } from '@angular/ssr';
import { database } from './core/database';

/**
 * Build-time route lists for the prerenderer. Each list runs in Node during
 * `nx build app` and hits the API (base URL from `GAM_PRERENDER_API_URL`); if
 * the API cannot be reached the build still succeeds and only the static routes
 * are prerendered. A page published after the deploy falls back to the CSR
 * shell until the next nightly rebuild.
 */
async function listParams(route: 'news' | 'fields' | 'facilities'): Promise<Record<string, string>[]> {
  try {
    if (route === 'news') {
      const { data } = await database
        .from('announcements')
        .select('id')
        .eq('is_published', true)
        .order('created_at', { ascending: false })
        .limit(500);
      return (data ?? []).map((row) => ({ id: String(row['id']) }));
    }
    const table = route === 'fields' ? 'study_fields' : 'facilities';
    const { data } = await database.from(table).select('slug').eq('is_active', true).limit(500);
    return (data ?? []).map((row) => ({ slug: String(row['slug']) }));
  } catch {
    return [];
  }
}

export const serverRoutes: ServerRoute[] = [
  // everything not listed below stays the client-rendered SPA shell
  { path: '**', renderMode: RenderMode.Client },
  { path: '', renderMode: RenderMode.Prerender },
  { path: 'news', renderMode: RenderMode.Prerender },
  {
    path: 'news/:id',
    renderMode: RenderMode.Prerender,
    fallback: PrerenderFallback.Client,
    getPrerenderParams: () => listParams('news'),
  },
  {
    path: 'fields/:slug',
    renderMode: RenderMode.Prerender,
    fallback: PrerenderFallback.Client,
    getPrerenderParams: () => listParams('fields'),
  },
  { path: 'rules', renderMode: RenderMode.Prerender },
  { path: 'preregister', renderMode: RenderMode.Prerender },
  { path: 'join-us', renderMode: RenderMode.Prerender },
  { path: 'faq', renderMode: RenderMode.Prerender },
  {
    path: 'facilities/:slug',
    renderMode: RenderMode.Prerender,
    fallback: PrerenderFallback.Client,
    getPrerenderParams: () => listParams('facilities'),
  },
];
