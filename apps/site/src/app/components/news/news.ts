import {
  Component,
  PLATFORM_ID,
  computed,
  signal,
  ElementRef,
  inject,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { database } from '../../core/database';
import { SiteProfileService } from '../../core/site-profile.service';
import { SiteHomeSectionsService } from '../../core/site-home-sections.service';
import { SsrCache } from '../../core/ssr-cache';

interface Announcement {
  id: string;
  title: string;
  body: string;
  image_url: string | null;
  created_at: string;
  is_published: boolean;
}

const jalaliDate = new Intl.DateTimeFormat('fa-IR', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

/** SsrCache key for the home-page news strip. */
const KEY = 'announcements.home';

@Component({
  selector: 'gam-news',
  templateUrl: './news.html',
  styleUrl: './news.scss',
  imports: [RouterLink],
})
export class NewsComponent {
  private el = inject(ElementRef);
  private readonly cache = inject(SsrCache);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  readonly profile = inject(SiteProfileService);
  private readonly sections = inject(SiteHomeSectionsService);

  announcements = signal<Announcement[]>([]);
  readonly showSection = computed(
    () =>
      this.profile.isDemoProfile ||
      this.loading() ||
      this.announcements().length > 0,
  );
  loading = signal(true);
  error = signal<string | null>(null);

  skeletons = [1, 2, 3];

  truncate(text: string, max = 120): string {
    if (!text) return '';
    return text.length > max ? text.slice(0, max) + '...' : text;
  }

  faDate(iso: string): string {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : jalaliDate.format(d);
  }

  constructor() {
    // apply the prerendered data synchronously, so the first client render
    // matches the server HTML (hydration); otherwise fetch (also after navigation)
    if (!this.applyFromCache()) void this.loadAnnouncements();
  }

  private applyFromCache(): boolean {
    const cached = this.cache.peek<Announcement[]>(KEY);
    if (cached === undefined) return false;
    this.announcements.set(cached);
    this.loading.set(false);
    this.sections.setSection(
      'news',
      this.profile.isDemoProfile || cached.length > 0,
    );
    return true;
  }

  private async loadAnnouncements(): Promise<void> {
    try {
      const { data, error } = await this.cache.resolve(KEY, () =>
        database
          .from('announcements')
          .select('id, title, body, image_url, created_at, is_published')
          .eq('is_published', true)
          .order('created_at', { ascending: false })
          .limit(6),
      );

      if (error) throw error;
      const list = data ?? [];
      this.announcements.set(list);
      this.sections.setSection(
        'news',
        this.profile.isDemoProfile || list.length > 0,
      );
    } catch {
      this.error.set('خطا در بارگذاری اخبار');
      this.sections.setSection('news', this.profile.isDemoProfile);
    } finally {
      this.loading.set(false);
    }

    if (!this.isBrowser) return;
    // Observe cards once they are in the DOM
    setTimeout(() => {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('visible');
            }
          });
        },
        { threshold: 0.1 },
      );
      const elements =
        this.el.nativeElement.querySelectorAll('.animate-on-scroll');
      elements.forEach((el: Element) => observer.observe(el));
    }, 100);
  }
}
