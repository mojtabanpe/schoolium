// Reads content/*.md and writes:
//  - src/app/content/pages.generated.ts  (typed content for prerendered pages)
//  - public/sitemap.xml                  (all URLs with automatic lastmod)
// Run: node apps/client/scripts/generate-content.mjs   (also hooked into `nx build client`)
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'https://schoolium.ir';
const FAQ_HEADINGS = ['سوالات متداول', 'پرسش‌های متداول', 'سؤالات متداول'];
// Static pages: lastmod only changes when the page content changes.
const STATIC_LASTMOD = { privacy: '2026-12-09' };
// Internal paths that exist outside content/*.md.
const KNOWN_PATHS = new Set(['/', '/privacy', '/blog']);

function fail(msg) {
  console.error(`generate-content: ${msg}`);
  process.exit(1);
}

function inline(text) {
  const out = [];
  const re = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    if (m[1]) {
      if (!/^(\/($|[^/])|https:\/\/)/.test(m[2]))
        fail(`bad link target: ${m[2]}`);
      out.push({ text: m[1], href: m[2] });
    } else out.push({ text: m[3], bold: true });
    last = re.lastIndex;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}
const plain = (segs) => segs.map((s) => s.text).join('');

/** Dates from git history (first and last commit of the file); mtime if untracked. */
function fileDates(file) {
  const git = (args) => {
    try {
      return execFileSync('git', ['log', ...args, '--format=%cs', '--', file], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
        .trim()
        .split('\n')
        .filter(Boolean);
    } catch {
      return [];
    }
  };
  const all = git([]);
  const mtime = statSync(file).mtime.toISOString().slice(0, 10);
  return {
    date: all.length ? all[all.length - 1] : mtime,
    updated: all.length ? all[0] : mtime,
  };
}

function parse(file) {
  const raw = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const fm = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(raw);
  if (!fm) fail(`${file}: missing frontmatter`);
  const meta = {};
  for (const line of fm[1].split('\n')) {
    const i = line.indexOf(':');
    if (i > 0)
      meta[line.slice(0, i).trim()] = line
        .slice(i + 1)
        .trim()
        .replace(/^["']|["']$/g, '');
  }
  for (const k of ['slug', 'title', 'description'])
    if (!meta[k]) fail(`${file}: frontmatter "${k}" required`);
  if (meta.draft === 'true') return null;
  if (!/^\/(blog\/)?[a-z0-9]+(-[a-z0-9]+)*$/.test(meta.slug))
    fail(`${file}: bad slug ${meta.slug}`);
  const kind = meta.slug.startsWith('/blog/') ? 'blog' : 'page';

  const blocks = [];
  const faqs = [];
  let h1 = '';
  let inFaq = false;
  let faqQ = null;
  let para = [];
  let list = null;
  let table = null;
  const flush = () => {
    if (!para.length) return;
    const segs = inline(para.join(' '));
    if (inFaq && faqQ) faqs.push({ q: faqQ, a: plain(segs) });
    else if (!inFaq) blocks.push({ t: 'p', c: segs });
    para = [];
  };
  const flushList = () => {
    if (list && !inFaq) blocks.push({ t: 'ul', items: list });
    list = null;
  };
  const flushTable = () => {
    if (table && !inFaq)
      blocks.push({ t: 'table', head: table.head, rows: table.rows });
    table = null;
  };
  const flushAll = () => {
    flush();
    flushList();
    flushTable();
  };
  for (const line of fm[2].split('\n')) {
    let m;
    if ((m = /^#\s+(.+)$/.exec(line))) {
      flushAll();
      if (h1) fail(`${file}: more than one H1`);
      h1 = plain(inline(m[1].trim()));
    } else if ((m = /^(#{2,3})\s+(.+)$/.exec(line))) {
      flushAll();
      const text = m[2].trim();
      if (m[1] === '##') {
        inFaq = FAQ_HEADINGS.includes(text);
        faqQ = null;
        blocks.push(
          inFaq
            ? { t: 'faq-anchor', c: inline(text) }
            : { t: 'h2', c: inline(text) },
        );
      } else if (inFaq) faqQ = plain(inline(text));
      else blocks.push({ t: 'h3', c: inline(text) });
    } else if (/^\|/.test(line)) {
      flush();
      flushList();
      const cells = line
        .trim()
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((c) => c.trim());
      if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
      const row = cells.map(inline);
      if (!table) table = { head: row, rows: [] };
      else table.rows.push(row);
    } else if ((m = /^[-*]\s+(.+)$/.exec(line))) {
      flush();
      flushTable();
      (list ??= []).push(inline(m[1]));
    } else if (
      (m = /^!\[([^\]]*)\]\((\/[^)\s]+)\)\{(\d+)x(\d+)\}$/.exec(line.trim()))
    ) {
      flushAll();
      blocks.push({
        t: 'img',
        src: m[2],
        alt: m[1],
        width: Number(m[3]),
        height: Number(m[4]),
      });
    } else if (!line.trim()) flushAll();
    else {
      flushList();
      flushTable();
      para.push(line.trim());
    }
  }
  flushAll();
  if (!h1) fail(`${file}: missing H1`);
  if (!faqs.length) {
    const i = blocks.findIndex((b) => b.t === 'faq-anchor');
    if (i >= 0) blocks.splice(i, 1);
  }
  return {
    kind,
    slug: meta.slug.replace(/^\/(blog\/)?/, ''),
    path: meta.slug,
    title: meta.title,
    description: meta.description,
    h1,
    ...fileDates(file),
    blocks,
    faqs,
  };
}

const pages = [];
for (const f of readdirSync(join(root, 'content'))
  .filter((f) => f.endsWith('.md') && f !== 'README.md')
  .sort()) {
  const p = parse(join(root, 'content', f));
  if (p) pages.push(p);
}
const paths = new Set(pages.map((p) => p.path));
if (paths.size !== pages.length) fail('duplicate slugs');
for (const p of pages) {
  const check = (segs) =>
    segs.forEach((s) => {
      if (
        s.href?.startsWith('/') &&
        !paths.has(s.href) &&
        !KNOWN_PATHS.has(s.href)
      )
        fail(`${p.path}: broken internal link ${s.href}`);
    });
  for (const b of p.blocks) {
    if (b.c) check(b.c);
    if (b.items) b.items.forEach(check);
    if (b.head) {
      b.head.forEach(check);
      b.rows.forEach((r) => r.forEach(check));
    }
  }
}
pages.sort(
  (a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug),
);

const ts =
  `// AUTO-GENERATED by apps/client/scripts/generate-content.mjs from apps/client/content/*.md. Do not edit.\n` +
  `import type { ContentPage } from './content.types';\n\n` +
  `export const CONTENT_PAGES: ContentPage[] = ${JSON.stringify(pages, null, 2)};\n`;
writeFileSync(join(root, 'src/app/content/pages.generated.ts'), ts);

const max = (ds) => ds.reduce((a, b) => (a > b ? a : b));
const urls = [
  {
    loc: '/',
    lastmod: max([...pages.map((p) => p.updated), STATIC_LASTMOD.privacy]),
  },
  { loc: '/privacy', lastmod: STATIC_LASTMOD.privacy },
];
const blog = pages.filter((p) => p.kind === 'blog');
if (blog.length)
  urls.push({ loc: '/blog', lastmod: max(blog.map((p) => p.updated)) });
for (const p of pages) urls.push({ loc: p.path, lastmod: p.updated });
const xml =
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  urls
    .map(
      (u) =>
        `  <url>\n    <loc>${ORIGIN}${u.loc}</loc>\n    <lastmod>${u.lastmod}</lastmod>\n  </url>\n`,
    )
    .join('') +
  `</urlset>\n`;
writeFileSync(join(root, 'public/sitemap.xml'), xml);
console.log(
  `generate-content: ${pages.length} pages, ${urls.length} sitemap URLs`,
);
