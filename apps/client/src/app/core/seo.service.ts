import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { ActivatedRouteSnapshot, NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import {
  LANDING_FAQS,
  LANDING_FEATURE_LIST,
} from '../pages/landing/landing.seo-data';

export const SITE_ORIGIN = 'https://schoolium.ir';

export interface RouteSeo {
  title: string;
  description: string;
  /** Canonical path relative to SITE_ORIGIN (e.g. '/' or '/schools'). Omit on noindex/404 pages. */
  canonicalPath?: string;
  noindex?: boolean;
  /** Emit Organization + SoftwareApplication + FAQPage JSON-LD (landing page only). */
  landingSchema?: boolean;
  /** Custom JSON-LD payload (content pages). */
  jsonLd?: Record<string, unknown>;
  /** og:type, defaults to 'website'. */
  ogType?: 'website' | 'article';
}

const JSON_LD_ATTR = 'data-schoolium-seo';

/**
 * Keeps `<title>`, description, Open Graph, `<link rel="canonical">`, robots
 * noindex and landing JSON-LD synchronized with the active route in both
 * build-time prerendering and client-side navigation.
 */
@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly router = inject(Router);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly doc = inject(DOCUMENT);

  private started = false;

  init(): void {
    if (this.started) return;
    this.started = true;
    this.applyFromRouter();
    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe(() => this.applyFromRouter());
  }

  private applyFromRouter(): void {
    let snap: ActivatedRouteSnapshot = this.router.routerState.snapshot.root;
    while (snap.firstChild) snap = snap.firstChild;
    const seo = snap.data['seo'] as RouteSeo | undefined;
    if (!seo) return;
    this.apply(seo);
  }

  apply(seo: RouteSeo): void {
    this.title.setTitle(seo.title);
    this.meta.updateTag({ name: 'description', content: seo.description });
    this.meta.updateTag({ property: 'og:title', content: seo.title });
    this.meta.updateTag({
      property: 'og:description',
      content: seo.description,
    });

    this.meta.updateTag({
      property: 'og:type',
      content: seo.ogType ?? 'website',
    });

    if (seo.noindex) {
      this.meta.updateTag({ name: 'robots', content: 'noindex, nofollow' });
    } else {
      this.meta.removeTag('name="robots"');
    }

    if (seo.canonicalPath && !seo.noindex) {
      const href = `${SITE_ORIGIN}${seo.canonicalPath}`;
      this.setCanonical(href);
      this.meta.updateTag({ property: 'og:url', content: href });
    } else {
      this.removeCanonical();
      this.meta.removeTag('property="og:url"');
    }

    if (seo.jsonLd) {
      this.setJsonLd(seo.jsonLd);
    } else if (seo.landingSchema) {
      this.setJsonLd(buildLandingSchema());
    } else {
      this.removeJsonLd();
    }
  }

  private setCanonical(href: string): void {
    let link = this.doc.head.querySelector<HTMLLinkElement>(
      'link[rel="canonical"]',
    );
    if (!link) {
      link = this.doc.createElement('link');
      link.setAttribute('rel', 'canonical');
      this.doc.head.appendChild(link);
    }
    link.setAttribute('href', href);
  }

  private removeCanonical(): void {
    this.doc.head.querySelector('link[rel="canonical"]')?.remove();
  }

  private setJsonLd(payload: object): void {
    let script = this.doc.head.querySelector<HTMLScriptElement>(
      `script[type="application/ld+json"][${JSON_LD_ATTR}]`,
    );
    if (!script) {
      script = this.doc.createElement('script');
      script.type = 'application/ld+json';
      script.setAttribute(JSON_LD_ATTR, 'true');
      this.doc.head.appendChild(script);
    }
    script.textContent = JSON.stringify(payload);
  }

  private removeJsonLd(): void {
    this.doc.head
      .querySelector(`script[type="application/ld+json"][${JSON_LD_ATTR}]`)
      ?.remove();
  }
}

/**
 * Structured data built strictly from existing landing copy: no fabricated
 * ratings, prices, review counts or statistics.
 */
export function buildLandingSchema(): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${SITE_ORIGIN}/#organization`,
        name: 'اسکولیوم',
        url: `${SITE_ORIGIN}/`,
        logo: `${SITE_ORIGIN}/logo.png`,
        description:
          'اسکولیوم — وب‌سایت اختصاصی و پنل مدیریت مدرسه، فارسی و راست‌به‌چپ؛ تحویل سایت و پنل در ۳ روز.',
      },
      {
        '@type': 'WebSite',
        '@id': `${SITE_ORIGIN}/#website`,
        url: `${SITE_ORIGIN}/`,
        name: 'اسکولیوم',
        inLanguage: 'fa-IR',
        publisher: { '@id': `${SITE_ORIGIN}/#organization` },
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${SITE_ORIGIN}/#product`,
        name: 'اسکولیوم',
        applicationCategory: 'EducationalApplication',
        operatingSystem: 'Web',
        inLanguage: 'fa-IR',
        url: `${SITE_ORIGIN}/`,
        description:
          'وب‌سایت اختصاصی و پنل مدیریت مدرسه، فارسی و راست‌به‌چپ؛ تحویل در ۳ روز.',
        publisher: { '@id': `${SITE_ORIGIN}/#organization` },
        featureList: LANDING_FEATURE_LIST,
      },
      {
        '@type': 'FAQPage',
        '@id': `${SITE_ORIGIN}/#faq`,
        mainEntity: LANDING_FAQS.map((item) => ({
          '@type': 'Question',
          name: item.q,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.a,
          },
        })),
      },
    ],
  };
}
