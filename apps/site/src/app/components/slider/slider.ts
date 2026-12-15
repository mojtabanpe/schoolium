import {
  Component,
  ElementRef,
  PLATFORM_ID,
  computed,
  inject,
  signal,
  viewChild,
  OnDestroy,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import type { SiteSlide } from '@schoolium/models';
import { database } from '../../core/database';
import { SiteProfileService } from '../../core/site-profile.service';
import { SiteHomeSectionsService } from '../../core/site-home-sections.service';
import { SsrCache } from '../../core/ssr-cache';
import { isExternalLink, linkFragment, linkPath } from '../../core/site-link';

/** how long a slide stays on screen before the rail advances on its own */
const AUTOPLAY_MS = 6000;

/** SsrCache key for the active hero slides. */
const KEY = 'slides.list';

@Component({
  selector: 'gam-slider',
  templateUrl: './slider.html',
  styleUrl: './slider.scss',
  imports: [RouterLink, NgTemplateOutlet],
})
export class SliderComponent implements OnDestroy {
  private el = inject(ElementRef);
  private rail = viewChild<ElementRef<HTMLElement>>('rail');
  private readonly cache = inject(SsrCache);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly profile = inject(SiteProfileService);
  private readonly sections = inject(SiteHomeSectionsService);

  slides = signal<SiteSlide[]>([]);
  loading = signal(true);
  readonly showSection = computed(
    () =>
      this.profile.isDemoProfile || this.loading() || this.slides().length > 0,
  );
  /** index of the slide the rail is parked on — drives the dot row */
  activeDot = signal(0);

  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    // apply the prerendered data synchronously, so the first client render
    // matches the server HTML (hydration); otherwise fetch
    const cached = this.cache.peek<SiteSlide[]>(KEY);
    if (cached !== undefined) {
      this.slides.set(cached);
      this.loading.set(false);
      this.sections.setSection(
        'slider',
        this.profile.isDemoProfile || cached.length > 0,
      );
    } else {
      void this.load();
    }
  }

  ngOnDestroy(): void {
    this.stopAutoplay();
  }

  isExternal = isExternalLink;
  routerPath = linkPath;
  fragment = linkFragment;

  private async load(): Promise<void> {
    const { data } = await this.cache.resolve(KEY, () =>
      database
        .from('site_slides')
        .select('*')
        .eq('is_active', true)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
    );

    const list = (data ?? []) as SiteSlide[];
    this.slides.set(list);
    this.loading.set(false);
    this.sections.setSection(
      'slider',
      this.profile.isDemoProfile || list.length > 0,
    );

    if (!this.isBrowser) return;
    // the slides only exist once the data lands, so observe them after the render
    setTimeout(() => {
      this.observeReveal();
      this.startAutoplay();
    }, 0);
  }

  /** step the rail one slide along; direction is in DOM order, not pixels */
  nudge(direction: -1 | 1): void {
    const rail = this.rail()?.nativeElement;
    if (!rail) return;
    // RTL scrollLeft runs negative toward later content, so later = -step
    rail.scrollBy({ left: -direction * this.step(), behavior: 'smooth' });
  }

  /** map the current scroll offset onto a slide index for the dot row */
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

  /** hovering or focusing the rail should not fight the visitor for control */
  pause(): void {
    this.stopAutoplay();
  }

  resume(): void {
    this.startAutoplay();
  }

  private startAutoplay(): void {
    this.stopAutoplay();
    if (this.slides().length < 2) return;
    this.timer = setInterval(() => {
      const next = (this.activeDot() + 1) % this.slides().length;
      this.goTo(next);
    }, AUTOPLAY_MS);
  }

  private stopAutoplay(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** width of one slide plus the gap, measured so it tracks the responsive card */
  private step(): number {
    const slide =
      this.rail()?.nativeElement.querySelector<HTMLElement>('.slide');
    return slide ? slide.getBoundingClientRect().width + 16 : 320;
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
