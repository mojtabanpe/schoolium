import { buildContentSeo, contentPath } from './content.schema';
import { CONTENT_PAGES } from './pages.generated';

describe('content pages', () => {
  it('has unique kind/slug pairs and required fields', () => {
    const keys = CONTENT_PAGES.map(contentPath);
    expect(new Set(keys).size).toBe(keys.length);
    for (const p of CONTENT_PAGES) {
      expect(p.title).toBeTruthy();
      expect(p.description).toBeTruthy();
      expect(p.h1).toBeTruthy();
    }
  });

  it('builds canonical, Article and FAQPage JSON-LD per page', () => {
    for (const p of CONTENT_PAGES) {
      const seo = buildContentSeo(p);
      expect(seo.canonicalPath).toBe(contentPath(p));
      expect(seo.ogType).toBe('article');
      const types = (seo.jsonLd?.['@graph'] as { '@type': string }[]).map(
        (n) => n['@type'],
      );
      expect(types).toContain('Article');
      expect(types.includes('FAQPage')).toBe(p.faqs.length > 0);
    }
  });
});
