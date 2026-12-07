import { describe, expect, it } from 'vitest';
import { sanitizeRichHtml } from './sanitize-rich-html';

describe('sanitizeRichHtml', () => {
  it('keeps formatted text and uploaded images', () => {
    const html = sanitizeRichHtml(
      '<h2>عنوان</h2><p><strong>متن خبر</strong></p><img src="/storage/public/site-media/news-content/photo.jpg" alt="تصویر خبر">',
      document,
    );

    expect(html).toContain('<h2>عنوان</h2>');
    expect(html).toContain('<strong>متن خبر</strong>');
    expect(html).toContain('news-content/photo.jpg');
  });

  it('defers images in the body, which are never above the fold', () => {
    const html = sanitizeRichHtml(
      '<p><img src="/storage/a.jpg" alt="الف" loading="eager"></p>',
      document,
    );

    expect(html).toContain('loading="lazy"');
    expect(html).toContain('decoding="async"');
    expect(html).not.toContain('eager');
  });

  it('removes scripts, event handlers, and unsafe URLs', () => {
    const html = sanitizeRichHtml(
      '<script>alert(1)</script><img src="javascript:alert(1)" onerror="alert(1)"><a href="javascript:alert(1)">لینک</a>',
      document,
    );

    expect(html).not.toContain('script');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('onerror');
    expect(html).toContain('لینک');
  });
});
