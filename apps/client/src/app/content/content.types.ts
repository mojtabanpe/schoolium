export interface Inline {
  text: string;
  href?: string;
  bold?: boolean;
}

export type Block =
  | { t: 'h2' | 'h3' | 'p'; c: Inline[] }
  | { t: 'ul'; items: Inline[][] }
  | { t: 'table'; head: Inline[][]; rows: Inline[][][] }
  | { t: 'faq-anchor'; c: Inline[] }
  | { t: 'img'; src: string; alt: string; width: number; height: number };

export interface ContentPage {
  kind: 'page' | 'blog';
  slug: string;
  /** URL path, e.g. /school-website or /blog/foo */
  path: string;
  title: string;
  description: string;
  h1: string;
  /** ISO date YYYY-MM-DD */
  date: string;
  updated: string;
  blocks: Block[];
  faqs: { q: string; a: string }[];
}
