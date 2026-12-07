import { Injectable, Logger } from '@nestjs/common';
import { DataService } from '../data/data.service';

/** Public site origin; every <loc> is absolute, as the sitemap protocol requires. */
export const SITE_ORIGIN = 'https://demo.schoolium.ir';

/** Pages that exist without data. Preregister/join-us are forms but worth indexing. */
const STATIC_PAGES: { path: string; priority: string; changefreq: string }[] = [
  { path: '/', priority: '1.0', changefreq: 'weekly' },
  { path: '/news', priority: '0.8', changefreq: 'daily' },
  { path: '/preregister', priority: '0.8', changefreq: 'monthly' },
  { path: '/faq', priority: '0.6', changefreq: 'monthly' },
  { path: '/rules', priority: '0.5', changefreq: 'yearly' },
  { path: '/join-us', priority: '0.5', changefreq: 'monthly' },
];

/** Rebuilt at most this often: the sitemap is crawled rarely and the data changes slowly. */
const CACHE_MS = 60 * 60 * 1000;

type Row = Record<string, unknown>;

const escapeXml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const lastmodOf = (row: Row): string | undefined => {
  const raw = row['updated_at'] ?? row['created_at'];
  if (typeof raw !== 'string' && !(raw instanceof Date)) return undefined;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString().slice(0, 10);
};

@Injectable()
export class SeoService {
  private readonly logger = new Logger(SeoService.name);
  private cached: { xml: string; at: number } | null = null;

  constructor(private readonly data: DataService) {}

  async sitemap(now = Date.now()): Promise<string> {
    if (this.cached && now - this.cached.at < CACHE_MS) return this.cached.xml;
    const xml = await this.build();
    this.cached = { xml, at: now };
    return xml;
  }

  private async rows(table: string, column: string): Promise<Row[]> {
    try {
      return (await this.data.findMany(table, [{ column, operator: 'eq', value: true }])) as Row[];
    } catch (error) {
      // one broken table must not take the whole sitemap down
      this.logger.warn(`sitemap: ${table} unavailable: ${String(error)}`);
      return [];
    }
  }

  private async build(): Promise<string> {
    const urls: { loc: string; lastmod?: string; changefreq?: string; priority?: string }[] =
      STATIC_PAGES.map((page) => ({ loc: `${SITE_ORIGIN}${page.path}`, changefreq: page.changefreq, priority: page.priority }));

    const [news, fields, facilities] = await Promise.all([
      this.rows('announcements', 'is_published'),
      this.rows('study_fields', 'is_active'),
      this.rows('facilities', 'is_active'),
    ]);
    for (const row of news) {
      if (row['id'] == null) continue;
      urls.push({ loc: `${SITE_ORIGIN}/news/${encodeURIComponent(String(row['id']))}`, lastmod: lastmodOf(row), priority: '0.6' });
    }
    for (const row of fields) {
      if (typeof row['slug'] !== 'string' || !row['slug']) continue;
      urls.push({ loc: `${SITE_ORIGIN}/fields/${encodeURIComponent(row['slug'])}`, lastmod: lastmodOf(row), priority: '0.7' });
    }
    for (const row of facilities) {
      if (typeof row['slug'] !== 'string' || !row['slug']) continue;
      urls.push({ loc: `${SITE_ORIGIN}/facilities/${encodeURIComponent(row['slug'])}`, lastmod: lastmodOf(row), priority: '0.6' });
    }

    const body = urls
      .map((url) =>
        [
          '  <url>',
          `    <loc>${escapeXml(url.loc)}</loc>`,
          url.lastmod ? `    <lastmod>${url.lastmod}</lastmod>` : '',
          url.changefreq ? `    <changefreq>${url.changefreq}</changefreq>` : '',
          url.priority ? `    <priority>${url.priority}</priority>` : '',
          '  </url>',
        ]
          .filter(Boolean)
          .join('\n'),
      )
      .join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
  }
}
