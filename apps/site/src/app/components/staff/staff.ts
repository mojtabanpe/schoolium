import {
  Component,
  ElementRef,
  PLATFORM_ID,
  computed,
  inject,
  signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import type { SiteStaff } from '@schoolium/models';
import { database } from '../../core/database';
import { SiteProfileService } from '../../core/site-profile.service';
import { SiteHomeSectionsService } from '../../core/site-home-sections.service';
import { SsrCache } from '../../core/ssr-cache';

/** how many members are shown before the «سایر اعضای کادر» button */
const INITIAL_COUNT = 4;

/** SsrCache key for the active staff list. */
const KEY = 'staff.list';

@Component({
  selector: 'gam-staff',
  templateUrl: './staff.html',
  styleUrl: './staff.scss',
})
export class StaffComponent {
  private el = inject(ElementRef);
  private readonly cache = inject(SsrCache);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly profile = inject(SiteProfileService);
  private readonly sections = inject(SiteHomeSectionsService);

  staff = signal<SiteStaff[]>([]);
  loading = signal(true);
  expanded = signal(false);
  brokenPhotos = signal<Record<string, boolean>>({});

  /** the first few members, or everyone once the visitor asks for the rest */
  visible = computed(() =>
    this.expanded() ? this.staff() : this.staff().slice(0, INITIAL_COUNT),
  );
  hasMore = computed(() => this.staff().length > INITIAL_COUNT);

  skeletons = [1, 2, 3, 4];

  constructor() {
    // apply the prerendered data synchronously, so the first client render
    // matches the server HTML (hydration); otherwise fetch (also after navigation)
    const cached = this.cache.peek<SiteStaff[]>(KEY);
    if (cached !== undefined) {
      this.staff.set(cached);
      this.loading.set(false);
      this.sections.setSection(
        'staff',
        this.profile.isDemoProfile || cached.length > 0,
      );
    } else {
      void this.load();
    }
  }

  onPhotoError(id: string): void {
    this.brokenPhotos.update((map) => ({ ...map, [id]: true }));
  }

  initials(name: string): string {
    const parts = name
      .replace(/\(.*?\)/g, '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (parts.length === 0) return 'ک';
    if (parts.length === 1) return parts[0].slice(0, 1);
    return `${parts[0].slice(0, 1)}‌${parts[parts.length - 1].slice(0, 1)}`;
  }

  /** the credential lines authored one per line in the dashboard */
  lines(member: SiteStaff): string[] {
    return member.credentials
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  }

  toggle(): void {
    this.expanded.update((open) => !open);
    // the extra cards are new elements, so they need observing too
    setTimeout(() => this.observeReveal(), 0);
  }

  private async load(): Promise<void> {
    const { data } = await this.cache.resolve(KEY, () =>
      database
        .from('site_staff')
        .select('*')
        .eq('is_active', true)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
    );

    const list = (data ?? []) as SiteStaff[];
    this.staff.set(list);
    this.loading.set(false);
    this.sections.setSection(
      'staff',
      this.profile.isDemoProfile || list.length > 0,
    );

    if (!this.isBrowser) return;
    // the cards only exist once the data lands, so observe them after the render
    setTimeout(() => this.observeReveal(), 0);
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
