import {
  Component,
  ElementRef,
  PLATFORM_ID,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { formatCount } from '@schoolium/numerals';
import { database } from '../../core/database';
import { SsrCache } from '../../core/ssr-cache';

/** One row of `site_occasions`, as the dashboard writes it. */
interface Occasion {
  date: string;
  title: string;
  /** P9-12. Several occasions on one day; older rows have only `title`. */
  titles?: string[];
  is_holiday: boolean;
}

/** one card per calendar day; a day with several occasions lists them stacked */
interface OccasionDay {
  date: string;
  titles: string[];
  /** the whole day is a holiday if any of its occasions is */
  holiday: boolean;
}

const jalaliDay = new Intl.DateTimeFormat('fa-IR', {
  day: 'numeric',
  month: 'long',
});
const DAY_MS = 86_400_000;

/** SsrCache key for the upcoming-occasions rail. */
const KEY = 'occasions.upcoming';

/**
 * P9-1. «مناسبت‌های پیش‌رو», read from the database.
 *
 * This used to be an array of one month's occasions compiled into the bundle, which
 * meant the rail went stale the moment that month ended and only a deploy could fix
 * it. Rows now come from `site_occasions`, are edited on the dashboard's «مناسبت‌ها»
 * screen, and are deleted automatically a week after they pass by the API's
 * `site.occasion-cleanup` job. With no rows the whole section is hidden rather than
 * rendering an empty rail.
 */
@Component({
  selector: 'gam-timeline',
  templateUrl: './timeline.html',
  styleUrl: './timeline.scss',
})
export class TimelineComponent {
  private el = inject(ElementRef);
  private rail = viewChild<ElementRef<HTMLElement>>('rail');
  private readonly cache = inject(SsrCache);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  /** the occasions collapsed to one entry per day, in date order */
  readonly days = signal<OccasionDay[]>([]);
  readonly loading = signal(true);

  faDate(iso: string): string {
    const parsed = new Date(iso);
    return isNaN(parsed.getTime()) ? iso : jalaliDay.format(parsed);
  }

  isPast(ev: OccasionDay): boolean {
    return this.daysLeft(ev) < 0;
  }

  remaining(ev: OccasionDay): string {
    const days = this.daysLeft(ev);
    if (days < 0) return 'برگزار شد';
    if (days === 0) return 'امروز';
    if (days === 1) return 'فردا';
    return `${formatCount(days)} روز مانده`;
  }

  /** scroll the rail one card-width toward the start (-1) or the end (+1) */
  nudge(direction: -1 | 1): void {
    this.rail()?.nativeElement.scrollBy({
      left: direction * 240,
      behavior: 'smooth',
    });
  }

  private daysLeft(ev: OccasionDay): number {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.round((new Date(ev.date).getTime() - today.getTime()) / DAY_MS);
  }

  constructor() {
    // apply the prerendered data synchronously, so the first client render
    // matches the server HTML (hydration); otherwise fetch
    const cached = this.cache.peek<OccasionDay[]>(KEY);
    if (cached !== undefined) {
      this.days.set(cached);
      this.loading.set(false);
    } else {
      void this.load();
    }
  }

  private async load(): Promise<void> {
    try {
      const { data } = await this.cache.resolve(KEY, () =>
        database
          .from('site_occasions')
          .select('date, title, titles, is_holiday')
          .order('date', { ascending: true })
          .limit(200),
      );
      this.days.set(this.groupByDay((data ?? []) as Occasion[]));
    } catch {
      // A missing rail is better than an error on the home page; the section hides
      // itself when there is nothing to show.
      this.days.set([]);
    } finally {
      this.loading.set(false);
    }

    if (!this.isBrowser) return;
    // Observe *after* the rows are in the DOM. Observing in `afterNextRender` would
    // run against an empty list and the cards would never become visible — see the
    // scroll-reveal note in CLAUDE.md.
    setTimeout(() => this.revealAndCentre(), 100);
  }

  private groupByDay(rows: Occasion[]): OccasionDay[] {
    return [...rows]
      .map((row) => ({ ...row, titles: this.titlesOf(row) }))
      .filter((row) => !!row.date && row.titles.length > 0)
      .sort((a, b) => a.date.localeCompare(b.date))
      .reduce<OccasionDay[]>((acc, row) => {
        const day = acc.at(-1);
        if (day?.date === row.date) {
          // Two rows on the same date merge into one card, and so do the titles
          // inside a single row — either way each one gets its own line.
          day.titles.push(...row.titles);
          day.holiday ||= !!row.is_holiday;
        } else {
          acc.push({ date: row.date, titles: [...row.titles], holiday: !!row.is_holiday });
        }
        return acc;
      }, []);
  }

  /** `titles` when the dashboard wrote a list, else the single `title` it used to. */
  private titlesOf(row: Occasion): string[] {
    const many = (row.titles ?? []).map((title) => title?.trim()).filter(Boolean) as string[];
    if (many.length) return many;
    return row.title?.trim() ? [row.title.trim()] : [];
  }

  private revealAndCentre(): void {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) entry.target.classList.add('visible');
        });
      },
      { threshold: 0.15 },
    );
    this.el.nativeElement
      .querySelectorAll('.animate-on-scroll')
      .forEach((el: Element) => observer.observe(el));

    // open the rail on the next upcoming occasion rather than the oldest one,
    // scrolling only the rail itself so the page position is left alone
    const rail = this.rail()?.nativeElement;
    const upcoming = rail?.querySelector<HTMLElement>('.tl-item:not(.is-past)');
    if (!rail || !upcoming) return;
    // measured rather than offset-based, so it holds in RTL where scrollLeft goes negative
    const railBox = rail.getBoundingClientRect();
    const itemBox = upcoming.getBoundingClientRect();
    rail.scrollLeft +=
      itemBox.left + itemBox.width / 2 - (railBox.left + railBox.width / 2);
  }
}
