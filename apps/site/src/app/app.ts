import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { PromoModalComponent } from './components/promo-modal/promo-modal';
import { SeoService } from './core/seo.service';
import { SiteProfileService } from './core/site-profile.service';
import { SiteThemeService } from './core/site-theme.service';
import { SchoolNotFoundPage } from './pages/school-not-found/school-not-found';
import { SchoolLoadErrorPage } from './pages/school-load-error/school-load-error';

@Component({
  imports: [
    RouterOutlet,
    PromoModalComponent,
    SchoolNotFoundPage,
    SchoolLoadErrorPage,
  ],
  selector: 'gam-app-root',
  template: `
    @if (profile.loadState() === 'not_found') {
      <gam-school-not-found />
    } @else if (profile.loadState() === 'error') {
      <gam-school-load-error />
    } @else if (profile.loadState() === 'loading') {
      <main
        class="min-h-screen flex items-center justify-center bg-[var(--bg)] text-sm text-[var(--muted)]"
        aria-busy="true"
      >
        در حال بارگذاری…
      </main>
    } @else {
      <router-outlet />
      @if (profile.isDemoProfile) {
        <gam-promo-modal />
      }
    }
  `,
})
export class App {
  readonly profile = inject(SiteProfileService);

  constructor() {
    inject(SeoService).init();
    inject(SiteThemeService).init();
  }
}
