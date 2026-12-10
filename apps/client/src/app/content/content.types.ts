export interface Inline {
  text: string;
  href?: string;
  bold?: boolean;
}

export type Block =
  | { t: 'h2' | 'h3' | 'p'; c: Inline[] }
  | { t: 'ul'; items: Inline[][] }
  | { t: 'faq-anchor' };

export interface ContentPage {
  kind: 'lp' | 'blog';
  slug: string;
  title: string;
  description: string;
  h1: string;
  /** ISO date YYYY-MM-DD */
  date: string;
  updated: string;
  blocks: Block[];
  faqs: { q: string; a: string }[];
}
