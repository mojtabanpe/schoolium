import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { ActivatedRouteSnapshot, NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { SiteProfileService } from './site-profile.service';
import { SiteThemeService } from './site-theme.service';

/** Demo-only defaults; real schools get titles from loaded school data. */
export const DEMO_SITE_ORIGIN = 'https://demo.schoolium.ir';
export const DEMO_SITE_NAME = 'مدرسه نمونه اسکولیوم (دمو)';
const DEMO_DEFAULT_DESCRIPTION =
  'مدرسه نمونه اسکولیوم (دمو)؛ پیش‌دبستانی، دبستان و دبیرستان غیردولتی در تهران. زیرساخت هوشمند وب‌سایت و مدیریت مدرسه با اسکولیوم';

/** Route `data` read by the SEO service; detail pages call `setPage` once their data loads. */
export interface SeoRouteData {
  title?: string;
  description?: string;
  /** the page calls `setPage` itself once its row is known (detail pages) */
  seoFromPage?: boolean;
}

@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly profile = inject(SiteProfileService);
  private readonly theme = inject(SiteThemeService);

  init(): void {
    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe(() => {
        if (this.profile.loadState() === 'not_found') {
          this.setUnavailableShell();
          return;
        }
        if (this.profile.loadState() !== 'ready') {
          return;
        }
        let route: ActivatedRouteSnapshot =
          this.router.routerState.snapshot.root;
        while (route.firstChild) route = route.firstChild;
        const data = route.data as SeoRouteData;
        if (data.seoFromPage) {
          this.applyIndexing(true);
          this.setUrl();
        } else {
          this.setPage(data.title, data.description);
        }
      });

    if (!this.profile.isDemoProfile && this.profile.loadState() === 'loading') {
      this.setRobots('noindex, nofollow');
    }
  }

  /** Unknown or unpublished host — no structured data, neutral title. */
  setUnavailableShell(): void {
    const title = 'نشانی یافت نشد | اسکولیوم';
    this.title.setTitle(title);
    this.meta.updateTag({ name: 'description', content: '' });
    this.meta.updateTag({ property: 'og:title', content: title });
    this.meta.updateTag({ property: 'og:description', content: '' });
    this.meta.removeTag('property="og:image"');
    this.meta.removeTag('name="twitter:image"');
    this.setRobots('noindex, nofollow');
    this.clearJsonLd();
    this.clearCanonical();
  }

  /** Missing detail rows (news, study field, …). */
  setContentNotFound(pageTitle: string): void {
    const siteName =
      this.theme.config().schoolName || this.profile.context()?.name || 'مدرسه';
    const fullTitle = `${pageTitle} | ${siteName}`;
    this.title.setTitle(fullTitle);
    this.meta.updateTag({ name: 'description', content: pageTitle });
    this.setRobots('noindex, nofollow');
    this.clearJsonLd();
    this.setUrl();
  }

  applyIndexing(index: boolean): void {
    if (this.profile.isDemoProfile) {
      this.setRobots('index, follow');
      return;
    }
    if (this.profile.loadState() !== 'ready') {
      this.setRobots('noindex, nofollow');
      return;
    }
    this.setRobots(index ? 'index, follow' : 'noindex, nofollow');
  }

  private setRobots(content: string): void {
    this.meta.updateTag({ name: 'robots', content });
  }

  private clearJsonLd(): void {
    this.document.getElementById('site-json-ld')?.remove();
  }

  private clearCanonical(): void {
    this.document.head
      .querySelector<HTMLLinkElement>('link[rel="canonical"]')
      ?.remove();
  }

  private siteName(): string {
    if (this.profile.isDemoProfile) {
      return DEMO_SITE_NAME;
    }
    return (
      this.theme.config().schoolName || this.profile.context()?.name || 'مدرسه'
    );
  }

  private origin(): string {
    const o = this.profile.siteOrigin();
    if (o) return o.replace(/\/$/, '');
    if (this.profile.isDemoProfile) return DEMO_SITE_ORIGIN;
    return '';
  }

  private defaultDescription(): string {
    if (this.profile.isDemoProfile) {
      return DEMO_DEFAULT_DESCRIPTION;
    }
    const name = this.siteName();
    const city = this.profile.context()?.city;
    return city
      ? `وب‌سایت رسمی ${name} در ${city}. پیش‌ثبت‌نام و اطلاعات مدرسه.`
      : `وب‌سایت رسمی ${name}. پیش‌ثبت‌نام و اطلاعات مدرسه.`;
  }

  setPage(title?: string, description?: string, image?: string | null): void {
    const siteName = this.siteName();
    const fullTitle = title ? `${title} | ${siteName}` : siteName;
    const text = (description || this.defaultDescription())
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160);
    const origin = this.origin();
    const path = this.router.url.split(/[?#]/)[0];
    const url = origin ? origin + path : path;
    const picture = image
      ? new URL(image, origin || undefined).toString()
      : this.profile.isDemoProfile && origin
        ? `${origin}/og-image.png`
        : null;

    this.title.setTitle(fullTitle);
    this.applyIndexing(true);
    this.meta.updateTag({ name: 'description', content: text });
    this.meta.updateTag({ property: 'og:title', content: fullTitle });
    this.meta.updateTag({ property: 'og:description', content: text });
    this.meta.updateTag({ property: 'og:site_name', content: siteName });
    if (picture) {
      this.meta.updateTag({ property: 'og:image', content: picture });
      this.meta.updateTag({ name: 'twitter:image', content: picture });
    } else {
      this.meta.removeTag('property="og:image"');
      this.meta.removeTag('name="twitter:image"');
    }
    this.meta.updateTag({ name: 'twitter:title', content: fullTitle });
    this.meta.updateTag({ name: 'twitter:description', content: text });
    this.syncJsonLd(siteName, url, origin);

    this.setUrl(url);
  }

  private setUrl(url?: string): void {
    const origin = this.origin();
    const resolved =
      url ??
      (origin
        ? origin + this.router.url.split(/[?#]/)[0]
        : this.router.url.split(/[?#]/)[0]);
    this.meta.updateTag({ property: 'og:url', content: resolved });
    let canonical = this.document.head.querySelector<HTMLLinkElement>(
      'link[rel="canonical"]',
    );
    if (!canonical) {
      canonical = this.document.createElement('link');
      canonical.rel = 'canonical';
      this.document.head.appendChild(canonical);
    }
    canonical.href = resolved;
  }

  private syncJsonLd(siteName: string, url: string, origin: string): void {
    let node = this.document.getElementById('site-json-ld');
    if (!this.profile.isDemoProfile) {
      if (!origin) return;
      const city = this.profile.context()?.city;
      const payload = {
        '@context': 'https://schema.org',
        '@type': 'EducationalOrganization',
        name: siteName,
        url,
        ...(city
          ? {
              address: {
                '@type': 'PostalAddress',
                addressLocality: city,
                addressCountry: 'IR',
              },
            }
          : {}),
      };
      if (!node) {
        node = this.document.createElement('script');
        node.id = 'site-json-ld';
        node.setAttribute('type', 'application/ld+json');
        this.document.head.appendChild(node);
      }
      node.textContent = JSON.stringify(payload);
      return;
    }
    if (node) node.remove();
  }
}
