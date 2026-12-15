import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ScrollService } from '../../core/scroll.service';
import { database } from '../../core/database';
import { SsrCache } from '../../core/ssr-cache';
import { SiteProfileService } from '../../core/site-profile.service';
import { SiteThemeService } from '../../core/site-theme.service';

interface SiteSettings {
  instagram_url: string;
  telegram_url: string;
  rubika_url: string;
  phone: string;
  address: string;
  email: string;
}

const DEMO_DEFAULT_SETTINGS: SiteSettings = {
  instagram_url: '',
  telegram_url: '',
  rubika_url: '',
  phone: '021-00000000',
  address: 'تهران، خیابان نمونه، پلاک ۱ (دادهٔ آزمایشی دمو)',
  email: 'demo@schoolium.ir',
};

const EMPTY_SETTINGS: SiteSettings = {
  instagram_url: '',
  telegram_url: '',
  rubika_url: '',
  phone: '',
  address: '',
  email: '',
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
  readonly profile = inject(SiteProfileService);
  private readonly theme = inject(SiteThemeService);

  readonly schoolName = computed(
    () =>
      this.theme.config().schoolName ||
      this.profile.context()?.name ||
      (this.profile.isDemoProfile ? 'مدرسه نمونه اسکولیوم' : 'مدرسه'),
  );

  newsletterEmail = signal('');
  newsletterDone = signal(false);
  newsletterError = signal<string | null>(null);
  subscribing = signal(false);

  settings = signal<SiteSettings>(
    this.profile.isDemoProfile
      ? { ...DEMO_DEFAULT_SETTINGS }
      : { ...EMPTY_SETTINGS },
  );

  readonly pageLinks = computed(() => {
    const links = [
      { label: 'پیش‌ثبت‌نام دانش‌آموزان', path: '/preregister' },
      { label: 'همکاری با ما', path: '/join-us' },
    ];
    if (this.profile.isDemoProfile) {
      links.push(
        { label: 'سؤالات متداول', path: '/faq' },
        { label: 'قوانین و مقررات', path: '/rules' },
      );
    }
    return links;
  });

  readonly hasContactLine = computed(() => {
    const s = this.settings();
    return !!(s.address?.trim() || s.phone?.trim() || s.email?.trim());
  });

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

        const base = this.profile.isDemoProfile
          ? { ...DEMO_DEFAULT_SETTINGS }
          : { ...EMPTY_SETTINGS };
        const m = { ...base };
        for (const row of data ?? []) {
          if (row.key in m && row.value) {
            m[row.key as keyof SiteSettings] = row.value;
          }
        }
        return m;
      });
      this.settings.set(merged);
    } catch {
      // keep empty / demo defaults
    }
  }
}
