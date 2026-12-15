import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NavbarComponent } from '../../components/navbar/navbar';
import { FooterComponent } from '../../components/footer/footer';
import { database } from '../../core/database';
import { SiteThemeService } from '../../core/site-theme.service';
import { SsrCache } from '../../core/ssr-cache';

interface Announcement {
  id: string;
  title: string;
  body: string;
  image_url: string | null;
  created_at: string;
}

const jalaliDate = new Intl.DateTimeFormat('fa-IR', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

/** SsrCache key for the published-announcements list. */
const KEY = 'announcements.list';

@Component({
  selector: 'gam-news-list',
  templateUrl: './news-list.html',
  styleUrl: './news-list.scss',
  imports: [RouterLink, NavbarComponent, FooterComponent],
})
export class NewsListPage {
  private readonly theme = inject(SiteThemeService);
  readonly subtitle = computed(() => {
    const name = this.theme.config().schoolName;
    return name
      ? `آرشیو کامل اخبار و اطلاعیه‌های ${name}`
      : 'آرشیو اخبار و اطلاعیه‌های مدرسه';
  });

  announcements = signal<Announcement[]>([]);
  loading = signal(true);
  error = signal<string | null>(null);

  skeletons = [1, 2, 3, 4, 5, 6];

  private readonly cache = inject(SsrCache);

  constructor() {
    // apply the prerendered data synchronously, so the first client render
    // matches the server HTML (hydration); otherwise fetch (also after navigation)
    if (!this.applyFromCache()) void this.load();
  }

  private applyFromCache(): boolean {
    const cached = this.cache.peek<Announcement[]>(KEY);
    if (cached === undefined) return false;
    this.announcements.set(cached);
    this.loading.set(false);
    return true;
  }

  truncate(text: string, max = 160): string {
    if (!text) return '';
    return text.length > max ? text.slice(0, max) + '...' : text;
  }

  faDate(iso: string): string {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : jalaliDate.format(d);
  }

  private async load(): Promise<void> {
    try {
      const { data, error } = await this.cache.resolve(KEY, () =>
        database
          .from('announcements')
          .select('id, title, body, image_url, created_at')
          .eq('is_published', true)
          .order('created_at', { ascending: false }),
      );

      if (error) throw error;
      this.announcements.set(data ?? []);
    } catch {
      this.error.set('خطا در بارگذاری اخبار');
    } finally {
      this.loading.set(false);
    }
  }
}
