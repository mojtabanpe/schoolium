import { inject } from '@angular/core';
import { RedirectCommand, Router, type ResolveFn } from '@angular/router';
import { CONTENT_PAGES } from './pages.generated';
import { buildContentSeo } from './content.schema';
import type { ContentPage } from './content.types';
import type { RouteSeo } from '../core/seo.service';

export function findPage(kind: ContentPage['kind'], slug: string) {
  return CONTENT_PAGES.find((p) => p.kind === kind && p.slug === slug);
}

/** Resolves page content; unknown slugs go to the 404 page. */
export const contentPageResolver: ResolveFn<ContentPage | RedirectCommand> = (
  route,
) => {
  const kind = route.data['kind'] as ContentPage['kind'];
  const page = findPage(kind, route.paramMap.get('slug') ?? '');
  return page ?? new RedirectCommand(inject(Router).parseUrl('/404'));
};

export const contentSeoResolver: ResolveFn<RouteSeo | RedirectCommand> = (
  route,
) => {
  const kind = route.data['kind'] as ContentPage['kind'];
  const page = findPage(kind, route.paramMap.get('slug') ?? '');
  return page
    ? buildContentSeo(page)
    : new RedirectCommand(inject(Router).parseUrl('/404'));
};
