import {
  Component,
  ElementRef,
  PLATFORM_ID,
  computed,
  inject,
  signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import type { Facility } from '@schoolium/models';
import { database } from '../../core/database';
import { SiteProfileService } from '../../core/site-profile.service';
import { SiteHomeSectionsService } from '../../core/site-home-sections.service';
import { SsrCache } from '../../core/ssr-cache';

/** SsrCache key for the top-level facilities grid. */
const KEY = 'facilities.top';

@Component({
  selector: 'gam-facilities',
  templateUrl: './facilities.html',
  styleUrl: './facilities.scss',
  imports: [RouterLink],
})
export class FacilitiesComponent {
  private el = inject(ElementRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly cache = inject(SsrCache);
  private readonly profile = inject(SiteProfileService);
  private readonly sections = inject(SiteHomeSectionsService);

  /** top-level facilities only — children live on the detail pages */
  facilities = signal<Facility[]>([]);
  loading = signal(true);
  readonly showSection = computed(
    () =>
      this.profile.isDemoProfile ||
      this.loading() ||
      this.facilities().length > 0,
  );

  skeletons = [1, 2, 3, 4, 5, 6, 7, 8];

  constructor() {
    if (!this.applyFromCache()) void this.load();
  }

  private applyFromCache(): boolean {
    const cached = this.cache.peek<Facility[]>(KEY);
    if (cached === undefined) return false;
    this.facilities.set(cached);
    this.loading.set(false);
    this.sections.setSection(
      'facilities',
      this.profile.isDemoProfile || cached.length > 0,
    );
    return true;
  }

  private async load(): Promise<void> {
    const { data } = await this.cache.resolve(KEY, () =>
      database
        .from('facilities')
        .select('*')
        .eq('is_active', true)
        .is('parent_id', null)
        .order('sort_order', { ascending: true }),
    );

    const list = (data ?? []) as Facility[];
    this.facilities.set(list);
    this.loading.set(false);
    this.sections.setSection(
      'facilities',
      this.profile.isDemoProfile || list.length > 0,
    );

    // the cards only exist once the data lands, so observe them after the render
    if (this.isBrowser) setTimeout(() => this.observeReveal(), 0);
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
