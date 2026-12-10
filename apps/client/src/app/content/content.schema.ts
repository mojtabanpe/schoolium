import { SITE_ORIGIN, type RouteSeo } from '../core/seo.service';
import type { ContentPage } from './content.types';

const ORG_ID = `${SITE_ORIGIN}/#organization`;

export function contentPath(p: Pick<ContentPage, 'kind' | 'slug'>): string {
  return `/${p.kind}/${p.slug}`;
}

/** Article (+ FAQPage when the page has FAQs) + BreadcrumbList, from real page content only. */
export function buildContentSeo(p: ContentPage): RouteSeo {
  const url = `${SITE_ORIGIN}${contentPath(p)}`;
  const section =
    p.kind === 'blog' ? { name: 'وبلاگ', url: `${SITE_ORIGIN}/blog` } : null;
  const graph: Record<string, unknown>[] = [
    {
      '@type': 'Article',
      '@id': `${url}#article`,
      headline: p.h1,
      description: p.description,
      inLanguage: 'fa-IR',
      mainEntityOfPage: url,
      datePublished: p.date,
      dateModified: p.updated,
      image: `${SITE_ORIGIN}/og-image.png?v=3`,
      author: { '@id': ORG_ID },
      publisher: { '@id': ORG_ID },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'اسکولیوم',
          item: `${SITE_ORIGIN}/`,
        },
        ...(section
          ? [
              {
                '@type': 'ListItem',
                position: 2,
                name: section.name,
                item: section.url,
              },
            ]
          : []),
        {
          '@type': 'ListItem',
          position: section ? 3 : 2,
          name: p.h1,
          item: url,
        },
      ],
    },
  ];
  if (p.faqs.length) {
    graph.push({
      '@type': 'FAQPage',
      '@id': `${url}#faq`,
      mainEntity: p.faqs.map((f) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: f.a },
      })),
    });
  }
  return {
    title: p.title,
    description: p.description,
    canonicalPath: contentPath(p),
    ogType: 'article',
    jsonLd: { '@context': 'https://schema.org', '@graph': graph },
  };
}
