import {
  Component,
  ElementRef,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import type { SiteHonor } from '@schoolium/models';
import { computed, inject } from '@angular/core';
import { database } from '../../core/database';
import { SiteProfileService } from '../../core/site-profile.service';
import { SiteHomeSectionsService } from '../../core/site-home-sections.service';
import { SiteThemeService } from '../../core/site-theme.service';
import { SsrCache } from '../../core/ssr-cache';

/** SsrCache key for the active honors rail. */
const KEY = 'honors.list';

@Component({
  selector: 'gam-honors',
  templateUrl: './honors.html',
  styleUrl: './honors.scss',
})
export class HonorsComponent {
  private el = inject(ElementRef);
  private rail = viewChild<ElementRef<HTMLElement>>('rail');
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly cache = inject(SsrCache);
  readonly profile = inject(SiteProfileService);
  private readonly theme = inject(SiteThemeService);
  private readonly sections = inject(SiteHomeSectionsService);

  honors = signal<SiteHonor[]>([]);
  loading = signal(true);
  readonly subtitle = computed(() =>
    this.profile.isDemoProfile
      ? 'گوشه‌ای از دستاوردهای مدرسه نمونه اسکولیوم'
      : this.theme.config().schoolName
        ? `گوشه‌ای از دستاوردهای ${this.theme.config().schoolName}`
        : '',
  );
  readonly showSection = computed(
    () =>
      this.profile.isDemoProfile || this.loading() || this.honors().length > 0,
  );
  /** index of the slide the rail is parked on — drives the dot row */
  activeDot = signal(0);

  skeletons = [1, 2, 3, 4];

  constructor() {
    if (!this.applyFromCache()) void this.load();
  }

  private applyFromCache(): boolean {
    const cached = this.cache.peek<SiteHonor[]>(KEY);
    if (cached === undefined) return false;
    this.honors.set(cached);
    this.loading.set(false);
    this.sections.setSection(
      'honors',
      this.profile.isDemoProfile || cached.length > 0,
    );
    return true;
  }

  private async load(): Promise<void> {
    const { data } = await this.cache.resolve(KEY, () =>
      database
        .from('site_honors')
        .select('*')
        .eq('is_active', true)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
    );

    this.honors.set((data ?? []) as SiteHonor[]);
    this.loading.set(false);
    this.sections.setSection(
      'honors',
      this.profile.isDemoProfile || (data ?? []).length > 0,
    );

    // the cards only exist once the data lands, so observe them after the render
    if (this.isBrowser) setTimeout(() => this.observeReveal(), 0);
  }

  /** step the rail one card along; direction is in DOM order, not pixels */
  nudge(direction: -1 | 1): void {
    const rail = this.rail()?.nativeElement;
    if (!rail) return;
    // RTL scrollLeft runs negative toward later content, so later = -step
    rail.scrollBy({ left: -direction * this.step(), behavior: 'smooth' });
  }

  /** map the current scroll offset onto a card index for the dot row */
  onRailScroll(): void {
    const rail = this.rail()?.nativeElement;
    if (!rail) return;
    this.activeDot.set(Math.round(Math.abs(rail.scrollLeft) / this.step()));
  }

  goTo(index: number): void {
    const rail = this.rail()?.nativeElement;
    if (!rail) return;
    rail.scrollTo({ left: -index * this.step(), behavior: 'smooth' });
  }

  /** width of one slide plus the gap, measured so it tracks the responsive card */
  private step(): number {
    const card =
      this.rail()?.nativeElement.querySelector<HTMLElement>('.honor-slide');
    return card ? card.getBoundingClientRect().width + 24 : 260;
  }

  private observeReveal(): void {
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

    const elements =
      this.el.nativeElement.querySelectorAll('.animate-on-scroll');
    elements.forEach((el: Element) => observer.observe(el));
  }
}
