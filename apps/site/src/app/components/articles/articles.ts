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
import { database } from '../../core/database';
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
    title: 'راه‌های کنترل استرس',
    body: 'با تمرین تنفس عمیق، خواب کافی و برنامه‌ریزی واقع‌بینانه می‌توانید استرس امتحان را به حداقل برسانید و با آرامش بیشتری مطالعه کنید.',
  },
  {
    title: 'نمودار فراموشی و مرور به‌موقع',
    body: 'بر اساس منحنی فراموشی ابینگهاوس، مرور در فاصله‌های زمانی مشخص (یک روز، یک هفته و یک ماه بعد) ماندگاری مطالب را چند برابر می‌کند.',
  },
  {
    title: 'تکنیک‌های افزایش مهارت‌های فردی و دستیابی به موفقیت',
    body: 'موفقیت های فردی در ورزش، تحصیل و زندگی شخصی به مجموعه‌ای از مهارت‌ها و تلاش مستمر وابسته است. با هدف‌گذاری هوشمند، تقسیم اهداف بزرگ به گام‌های کوچک و ارزیابی منظم پیشرفت، می‌توانید مسیر رشد خود را هموار کنید.',
  },
  {
    title: 'برنامه‌ریزی هفتگی مطالعه',
    body: 'یک برنامه هفتگی منعطف با زمان‌های استراحت مشخص، بهره‌وری مطالعه را افزایش می‌دهد و از فرسودگی ذهنی جلوگیری می‌کند.',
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

  openIndex = signal(0);
  articles = signal<Article[]>(FALLBACK_ARTICLES);

  /**
   * The body is dashboard-authored HTML: allow-list it, then hand it to Angular as
   * trusted so <video> survives the default sanitizer.
   */
  renderedArticles = computed(() =>
    this.articles().map((article) => ({
      title: article.title,
      body: this.sanitizer.bypassSecurityTrustHtml(
        sanitizeRichHtml(article.body, this.document)
      ) as SafeHtml,
    }))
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
        { threshold: 0.15 }
      );

      const elements = this.el.nativeElement.querySelectorAll(
        '.animate-on-scroll, .animate-from-left, .animate-from-right'
      );
      elements.forEach((el: Element) => observer.observe(el));
    });
  }

  private applyFromCache(): boolean {
    const cached = this.cache.peek<Article[]>(KEY);
    if (cached === undefined) return false;
    this.articles.set(cached);
    this.openIndex.set(0);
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
      }
    } catch {
      // keep fallback articles
    }
  }
}
