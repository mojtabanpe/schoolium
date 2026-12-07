import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { ActivatedRouteSnapshot, NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

export const SITE_ORIGIN = 'https://demo.schoolium.ir';
export const SITE_NAME = 'مدرسه نمونه اسکولیوم (دمو)';
const DEFAULT_DESCRIPTION =
  'مدرسه نمونه اسکولیوم (دمو)؛ پیش‌دبستانی، دبستان و دبیرستان غیردولتی در تهران. زیرساخت هوشمند وب‌سایت و مدیریت مدرسه با اسکولیوم';
const DEFAULT_IMAGE = `${SITE_ORIGIN}/og-image.png`;

/** Route `data` read by the SEO service; detail pages call `setPage` once their data loads. */
export interface SeoRouteData {
  title?: string;
  description?: string;
  /** the page calls `setPage` itself once its row is known (detail pages) */
  seoFromPage?: boolean;
}

/**
 * One place for the title, description, canonical URL and the Open Graph / Twitter
 * tags. On every navigation it applies the route's static `data` (or the site
 * defaults); detail pages then refine it with `setPage` after their row loads.
 */
@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);

  init(): void {
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe(() => {
      let route: ActivatedRouteSnapshot = this.router.routerState.snapshot.root;
      while (route.firstChild) route = route.firstChild;
      const data = route.data as SeoRouteData;
      // a detail page may already have set its title during activation (from the
      // prerender cache), which runs before NavigationEnd: only fix the URL then
      if (data.seoFromPage) this.setUrl();
      else this.setPage(data.title, data.description);
    });
  }

  setPage(title?: string, description?: string, image?: string | null): void {
    const fullTitle = title ? `${title} | ${SITE_NAME}` : SITE_NAME;
    const text = (description || DEFAULT_DESCRIPTION).replace(/\s+/g, ' ').trim().slice(0, 160);
    const url = SITE_ORIGIN + this.router.url.split(/[?#]/)[0];
    const picture = image ? new URL(image, SITE_ORIGIN).toString() : DEFAULT_IMAGE;

    this.title.setTitle(fullTitle);
    this.meta.updateTag({ name: 'description', content: text });
    this.meta.updateTag({ property: 'og:title', content: fullTitle });
    this.meta.updateTag({ property: 'og:description', content: text });
    this.meta.updateTag({ property: 'og:image', content: picture });
    this.meta.updateTag({ name: 'twitter:title', content: fullTitle });
    this.meta.updateTag({ name: 'twitter:description', content: text });
    this.meta.updateTag({ name: 'twitter:image', content: picture });

    this.setUrl(url);
  }

  /** canonical and og:url for the current route */
  private setUrl(url = SITE_ORIGIN + this.router.url.split(/[?#]/)[0]): void {
    this.meta.updateTag({ property: 'og:url', content: url });
    let canonical = this.document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = this.document.createElement('link');
      canonical.rel = 'canonical';
      this.document.head.appendChild(canonical);
    }
    canonical.href = url;
  }
}
