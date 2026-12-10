import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Meta, Title } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { buildLandingSchema, SeoService } from './seo.service';

describe('SeoService', () => {
  let seo: SeoService;
  let title: Title;
  let meta: Meta;
  let doc: Document;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([])],
    });
    seo = TestBed.inject(SeoService);
    title = TestBed.inject(Title);
    meta = TestBed.inject(Meta);
    doc = TestBed.inject(DOCUMENT);
  });

  afterEach(() => {
    doc.head.querySelector('link[rel="canonical"]')?.remove();
    doc.head
      .querySelector('script[type="application/ld+json"][data-schoolium-seo]')
      ?.remove();
    meta.removeTag('name="robots"');
  });

  it('sets canonical, title, description and JSON-LD on landing', () => {
    seo.apply({
      title: 'اسکولیوم — پلتفرم وب‌سایت و مدیریت مدارس',
      description: 'توضیح تستی',
      canonicalPath: '/',
      landingSchema: true,
    });
    expect(title.getTitle()).toBe('اسکولیوم — پلتفرم وب‌سایت و مدیریت مدارس');
    expect(
      doc.head.querySelector('link[rel="canonical"]')?.getAttribute('href'),
    ).toBe('https://schoolium.ir/');
    expect(meta.getTag('name="robots"')).toBeNull();
    const script = doc.head.querySelector(
      'script[type="application/ld+json"][data-schoolium-seo]',
    );
    expect(script).toBeTruthy();
    const parsed = JSON.parse(script?.textContent ?? '{}');
    expect(parsed['@graph']).toHaveLength(4);
    expect(
      parsed['@graph'].map((n: { '@type': string }) => n['@type']),
    ).toEqual(expect.arrayContaining(['Organization', 'WebSite', 'FAQPage']));
  });

  it('sets noindex and strips canonical + JSON-LD on 404', () => {
    seo.apply({
      title: 'صفحه پیدا نشد | اسکولیوم',
      description: 'صفحهٔ مورد نظر پیدا نشد.',
      noindex: true,
    });
    expect(meta.getTag('name="robots"')?.content).toBe('noindex, nofollow');
    expect(doc.head.querySelector('link[rel="canonical"]')).toBeNull();
    expect(
      doc.head.querySelector(
        'script[type="application/ld+json"][data-schoolium-seo]',
      ),
    ).toBeNull();
  });

  it('landing JSON-LD has no fabricated prices or ratings', () => {
    const raw = JSON.stringify(buildLandingSchema());
    expect(raw).not.toContain('aggregateRating');
    expect(raw).not.toContain('ratingValue');
    expect(raw).not.toContain('priceCurrency');
  });
});
