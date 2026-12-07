import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ScrollService } from '../../core/scroll.service';
import { database } from '../../core/database';
import { SsrCache } from '../../core/ssr-cache';

interface SiteSettings {
  instagram_url: string;
  telegram_url: string;
  rubika_url: string;
  phone: string;
  address: string;
  email: string;
}

const DEFAULT_SETTINGS: SiteSettings = {
  instagram_url: '',
  telegram_url: '',
  rubika_url: '',
  phone: '021-00000000',
  address: 'تهران، خیابان نمونه، پلاک ۱ (دادهٔ آزمایشی دمو)',
  email: 'demo@schoolium.ir',
};

/** SsrCache key for the footer's merged site settings. */
const KEY = 'settings.footer';

@Component({
  selector: 'gam-footer',
  templateUrl: './footer.html',
  styleUrl: './footer.scss',
  imports: [RouterLink],
})
export class FooterComponent {
  private scroll = inject(ScrollService);
  private readonly cache = inject(SsrCache);

  newsletterEmail = signal('');
  newsletterDone = signal(false);
  newsletterError = signal<string | null>(null);
  subscribing = signal(false);

  settings = signal<SiteSettings>(DEFAULT_SETTINGS);

  quickLinks = [
    { label: 'صفحه اصلی', target: 'hero' },
    { label: 'درباره ما', target: 'why' },
    { label: 'مقاطع تحصیلی', target: 'levels' },
    { label: 'امکانات', target: 'facilities' },
    { label: 'کادر مدرسه', target: 'staff' },
    { label: 'اخبار', target: 'news' },
    { label: 'ویدیوی معرفی', target: 'showreel' },
    { label: 'افتخارات', target: 'honors' },
    { label: 'مقالات', target: 'articles' },
    { label: 'تماس با ما', target: 'contact' },
  ];

  /** standalone pages — routed, not scrolled to */
  pageLinks = [
    { label: 'پیش‌ثبت‌نام دانش‌آموزان', path: '/preregister' },
    { label: 'همکاری با ما', path: '/join-us' },
    { label: 'سؤالات متداول', path: '/faq' },
    { label: 'قوانین و مقررات', path: '/rules' },
  ];

  constructor() {
    if (!this.applyFromCache()) void this.loadSettings();
  }

  private applyFromCache(): boolean {
    const cached = this.cache.peek<SiteSettings>(KEY);
    if (cached === undefined) return false;
    this.settings.set(cached);
    return true;
  }

  onEmailInput(event: Event): void {
    this.newsletterEmail.set((event.target as HTMLInputElement).value);
    this.newsletterError.set(null);
  }

  async subscribe(event: Event): Promise<void> {
    event.preventDefault();
    const email = this.newsletterEmail().trim().toLowerCase();
    if (!email || this.subscribing()) return;

    this.subscribing.set(true);
    this.newsletterError.set(null);
    try {
      const { error } = await database
        .from('newsletter_subscribers')
        .insert({ email });

      // 23505 = unique violation → already subscribed, treat as success
      if (error && error.code !== '23505') throw error;
      this.newsletterDone.set(true);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message?: unknown }).message ?? '')
          : '';
      this.newsletterError.set(
        msg.includes('نمونه') ? msg : 'ثبت ایمیل ناموفق بود؛ دوباره تلاش کنید.',
      );
    } finally {
      this.subscribing.set(false);
    }
  }

  scrollTo(target: string): void {
    this.scroll.scrollTo(target);
  }

  private async loadSettings(): Promise<void> {
    try {
      const merged = await this.cache.resolve(KEY, async () => {
        const { data, error } = await database
          .from('site_settings')
          .select('key, value');
        if (error) throw error;

        const m = { ...DEFAULT_SETTINGS };
        for (const row of data ?? []) {
          if (row.key in m && row.value) {
            m[row.key as keyof SiteSettings] = row.value;
          }
        }
        return m;
      });
      this.settings.set(merged);
    } catch {
      // keep defaults
    }
  }
}
