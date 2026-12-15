import {
  Component,
  ElementRef,
  computed,
  inject,
  signal,
  afterNextRender,
} from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { DOCUMENT } from '@angular/common';
import { environment } from '../../../environments/environment';
import { database } from '../../core/database';
import { SiteProfileService } from '../../core/site-profile.service';
import { SiteHomeSectionsService } from '../../core/site-home-sections.service';
import { SsrCache } from '../../core/ssr-cache';
import { sanitizeRichHtml } from '../../core/sanitize-rich-html';

interface Article {
  title: string;
  body: string;
}

/** SsrCache key for the published-articles strip. */
const KEY = 'articles.strip';

// Shown until the database responds (and kept if it fails) so the section is never empty
const FALLBACK_ARTICLES: Article[] = [
  {
    title:
      'یادداشت نمونه ۱: برنامه‌ریزی مطالعه در طول سال تحصیلی (محتوای آزمایشی)',
    body: 'این متن یک مقالهٔ نمونه در قالب اسکولیوم است. مدیر مدرسه می‌تواند یادداشت‌ها و مقالات آموزشی اختصاصی مدرسه را از پنل مدیریت منتشر کند.',
  },
  {
    title: 'یادداشت نمونه ۲: همراهی خانواده در مسیر یادگیری (محتوای آزمایشی)',
    body: 'مقالهٔ نمونه برای نمایش ساختار آکاردئونی بخش مقالات وب‌سایت مدرسه؛ محتوای واقعی هر مدرسه از طریق داشبورد ویرایش می‌شود.',
  },
  {
    title:
      'یادداشت نمونه ۳: استفادهٔ مؤثر از کلاس آنلاین و مخزن درسی (محتوای آزمایشی)',
    body: 'نمونهٔ راهنمای آموزشی برای دانش‌آموزان و اولیا جهت آشنایی با امکانات دیجیتال مدرسه در سامانهٔ اسکولیوم.',
  },
];

@Component({
  selector: 'gam-articles',
  templateUrl: './articles.html',
  styleUrl: './articles.scss',
})
export class ArticlesComponent {
  private el = inject(ElementRef);
  private sanitizer = inject(DomSanitizer);
  private readonly cache = inject(SsrCache);
  private readonly document = inject(DOCUMENT);
  private readonly profile = inject(SiteProfileService);
  private readonly sections = inject(SiteHomeSectionsService);

  openIndex = signal(0);
  articles = signal<Article[]>(
    environment.siteProfile === 'demo' ? FALLBACK_ARTICLES : [],
  );
  readonly showSection = signal(environment.siteProfile === 'demo');

  /**
   * The body is dashboard-authored HTML: allow-list it, then hand it to Angular as
   * trusted so <video> survives the default sanitizer.
   */
  renderedArticles = computed(() =>
    this.articles().map((article) => ({
      title: article.title,
      body: this.sanitizer.bypassSecurityTrustHtml(
        sanitizeRichHtml(article.body, this.document),
      ) as SafeHtml,
    })),
  );

  toggle(i: number): void {
    this.openIndex.update((cur) => (cur === i ? -1 : i));
  }

  constructor() {
    // data on the server too, so the prerendered HTML has the real articles
    if (!this.applyFromCache()) void this.loadArticles();

    afterNextRender(() => {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('visible');
            }
          });
        },
        { threshold: 0.15 },
      );

      const elements = this.el.nativeElement.querySelectorAll(
        '.animate-on-scroll, .animate-from-left, .animate-from-right',
      );
      elements.forEach((el: Element) => observer.observe(el));
    });
  }

  private applyFromCache(): boolean {
    const cached = this.cache.peek<Article[]>(KEY);
    if (cached === undefined) return false;
    const show = cached.length > 0 || this.profile.isDemoProfile;
    const list =
      cached.length > 0
        ? cached
        : this.profile.isDemoProfile
          ? FALLBACK_ARTICLES
          : [];
    this.articles.set(list);
    this.openIndex.set(0);
    this.showSection.set(show);
    this.sections.setSection('articles', show);
    return true;
  }

  private async loadArticles(): Promise<void> {
    try {
      const { data, error } = await this.cache.resolve(KEY, () =>
        database
          .from('articles')
          .select('title, body')
          .eq('is_published', true)
          .order('created_at', { ascending: false })
          .limit(5),
      );

      if (error) throw error;
      if (data && data.length > 0) {
        this.articles.set(data);
        this.openIndex.set(0);
        this.showSection.set(true);
      } else if (this.profile.isDemoProfile) {
        this.articles.set(FALLBACK_ARTICLES);
        this.showSection.set(true);
      } else {
        this.articles.set([]);
        this.showSection.set(false);
      }
    } catch {
      if (this.profile.isDemoProfile) {
        this.articles.set(FALLBACK_ARTICLES);
        this.showSection.set(true);
      } else {
        this.showSection.set(false);
      }
    } finally {
      this.sections.setSection('articles', this.showSection());
    }
  }
}
