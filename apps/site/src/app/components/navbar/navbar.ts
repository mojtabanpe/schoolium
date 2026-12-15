import {
  Component,
  computed,
  signal,
  effect,
  HostListener,
  inject,
  ElementRef,
  DOCUMENT,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { ScrollService } from '../../core/scroll.service';
import {
  SiteHomeSectionsService,
  type HomeSectionId,
} from '../../core/site-home-sections.service';
import { SiteProfileService } from '../../core/site-profile.service';
import { SiteThemeService } from '../../core/site-theme.service';

/** a leaf link: either scrolls to a home-page section or routes to a page */
export interface NavItem {
  label: string;
  /** section id on the home page */
  target?: string;
  /** router path for standalone pages */
  path?: string;
  hint?: string;
}

export interface NavEntry extends NavItem {
  /** when present the entry renders as a dropdown instead of a link */
  children?: NavItem[];
}

@Component({
  selector: 'gam-navbar',
  templateUrl: './navbar.html',
  styleUrl: './navbar.scss',
  imports: [RouterLink],
})
export class NavbarComponent {
  private scroll = inject(ScrollService);
  private host = inject(ElementRef<HTMLElement>);
  private document = inject(DOCUMENT);
  private theme = inject(SiteThemeService);
  readonly profile = inject(SiteProfileService);

  readonly schoolName = computed(() => this.theme.config().schoolName);

  constructor() {
    // the menu panel scrolls internally, so the page behind it must not move
    effect(() => {
      this.document.body.classList.toggle('menu-open', this.isMobileMenuOpen());
    });
  }

  private readonly sections = inject(SiteHomeSectionsService);

  readonly dashboardLoginUrl =
    (environment.production
      ? environment.productionDashboardUrl
      : environment.localDashboardUrl
    ).replace(/\/$/, '') + '/login';

  readonly dashboardUrl = environment.production
    ? environment.productionDashboardUrl
    : environment.localDashboardUrl;

  sectionVisible(id: HomeSectionId): boolean {
    return this.sections.isShown(id, this.profile.isDemoProfile);
  }

  isScrolled = signal(false);
  isMobileMenuOpen = signal(false);

  /** label of the open dropdown (desktop) or expanded group (mobile), '' when none */
  openMenu = signal('');

  /**
   * Kept to five top-level entries — the flat list of every section made the
   * header unreadable. Anything added here should join an existing group
   * rather than become a sixth item.
   */
  readonly menu = computed((): NavEntry[] => {
    const demo = this.profile.isDemoProfile;
    const schoolGroupLabel = this.schoolName() || 'مدرسه';
    const aboutChildren: NavItem[] = [
      ...(demo
        ? [{ label: 'درباره ما', target: 'why', hint: 'معرفی و چشم‌انداز' }]
        : []),
      ...(this.sectionVisible('levels')
        ? [
            {
              label: 'مقاطع تحصیلی',
              target: 'levels',
              hint: 'دوره‌های آموزشی',
            },
          ]
        : []),
      ...(this.sectionVisible('facilities')
        ? [
            {
              label: 'امکانات',
              target: 'facilities',
              hint: 'فضاها و تجهیزات',
            },
          ]
        : []),
      ...(this.sectionVisible('staff')
        ? [
            {
              label: 'کادر مدرسه',
              target: 'staff',
              hint: 'مدیران و دبیران',
            },
          ]
        : []),
    ];
    const mediaChildren: NavItem[] = [
      ...(this.sectionVisible('news')
        ? [{ label: 'اخبار', target: 'news', hint: 'رویدادهای مدرسه' }]
        : []),
      ...(demo
        ? [
            {
              label: 'ویدیوی معرفی',
              target: 'showreel',
              hint: 'معرفی کوتاه مدرسه',
            },
          ]
        : []),
      ...(this.sectionVisible('honors')
        ? [
            {
              label: 'افتخارات',
              target: 'honors',
              hint: 'دستاوردهای دانش‌آموزان',
            },
          ]
        : []),
      ...(this.sectionVisible('articles')
        ? [
            {
              label: 'مقالات',
              target: 'articles',
              hint: 'یادداشت‌های آموزشی',
            },
          ]
        : []),
    ];
    const serviceChildren: NavItem[] = [
      {
        label: 'پیش‌ثبت‌نام',
        path: '/preregister',
        hint: 'ثبت‌نام سال تحصیلی',
      },
      { label: 'همکاری با ما', path: '/join-us', hint: 'فرصت‌های شغلی' },
      ...(demo
        ? [
            {
              label: 'سؤالات متداول',
              path: '/faq',
              hint: 'پاسخ پرسش‌های رایج',
            },
            {
              label: 'قوانین و مقررات',
              path: '/rules',
              hint: 'آیین‌نامه مدرسه',
            },
          ]
        : []),
    ];
    const entries: NavEntry[] = [{ label: 'صفحه اصلی', target: 'hero' }];
    if (aboutChildren.length > 0) {
      entries.push({ label: schoolGroupLabel, children: aboutChildren });
    }
    if (mediaChildren.length > 0) {
      entries.push({ label: 'اخبار و رسانه', children: mediaChildren });
    }
    entries.push({ label: 'خدمات', children: serviceChildren });
    if (this.sectionVisible('contact')) {
      entries.push({ label: 'تماس با ما', target: 'contact' });
    }
    return entries;
  });

  @HostListener('window:scroll')
  onScroll(): void {
    this.isScrolled.set(window.scrollY > 30);
    this.openMenu.set('');
  }

  /** close an open dropdown when the click lands outside the navbar */
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.host.nativeElement.contains(event.target as Node)) {
      this.openMenu.set('');
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.openMenu.set('');
    this.isMobileMenuOpen.set(false);
  }

  toggleMenu(label: string): void {
    this.openMenu.update((v) => (v === label ? '' : label));
  }

  openDropdown(label: string): void {
    this.openMenu.set(label);
  }

  closeDropdown(): void {
    this.openMenu.set('');
  }

  scrollTo(target: string): void {
    this.scroll.scrollTo(target);
    this.closeAll();
  }

  scrollTop(): void {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  closeAll(): void {
    this.isMobileMenuOpen.set(false);
    this.openMenu.set('');
  }

  toggleMobileMenu(): void {
    this.isMobileMenuOpen.update((v) => !v);
    this.openMenu.set('');
  }
}
