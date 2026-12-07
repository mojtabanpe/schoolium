import { SeoService } from './seo.service';

describe('SeoService', () => {
  const data = {
    findMany: jest.fn(async (table: string) => {
      if (table === 'announcements') return [{ id: 'n1', created_at: '2026-11-01T10:00:00Z' }];
      if (table === 'study_fields') return [{ slug: 'riazi', updated_at: '2026-10-02T00:00:00Z' }, { slug: '' }];
      if (table === 'facilities') throw new Error('down');
      return [];
    }),
  };

  it('lists static pages, published news and active fields, and survives a broken table', async () => {
    const xml = await new SeoService(data as never).sitemap(0);
    expect(xml).toContain('<loc>https://demo.schoolium.ir/</loc>');
    expect(xml).toContain('<loc>https://demo.schoolium.ir/news/n1</loc>');
    expect(xml).toContain('<lastmod>2026-11-01</lastmod>');
    expect(xml).toContain('<loc>https://demo.schoolium.ir/fields/riazi</loc>');
    expect(xml).not.toContain('/fields/</loc>');
    expect(xml).not.toContain('/facilities/');
    expect(data.findMany).toHaveBeenCalledWith('announcements', [{ column: 'is_published', operator: 'eq', value: true }]);
  });

  it('caches for an hour', async () => {
    const service = new SeoService(data as never);
    data.findMany.mockClear();
    await service.sitemap(0);
    await service.sitemap(59 * 60 * 1000);
    expect(data.findMany).toHaveBeenCalledTimes(3);
  });
});
