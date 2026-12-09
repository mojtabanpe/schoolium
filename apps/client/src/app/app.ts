import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { AdtraceService } from './core/adtrace.service';
import { PwaUpdateService } from './core/pwa-update.service';
import { SeoService } from './core/seo.service';
import { HeaderComponent } from './layout/header.component';

/** Landing is '/', ignoring any query string or #fragment. */
function isLanding(url: string): boolean {
  return url.split(/[?#]/)[0] === '/';
}

@Component({
  imports: [RouterModule, HeaderComponent],
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  private readonly router = inject(Router);
  private readonly seo = inject(SeoService);
  private readonly adtrace = inject(AdtraceService);
  private readonly pwaUpdate = inject(PwaUpdateService);

  /** The landing page is full-bleed with its own nav, so hide the app chrome there. */
  readonly showChrome = signal(!isLanding(this.router.url));

  constructor() {
    this.seo.init();
    afterNextRender(() => {
      void this.adtrace.init();
      this.pwaUpdate.init();
    });
    this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((e) => this.showChrome.set(!isLanding(e.urlAfterRedirects)));
  }
}
