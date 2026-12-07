import { DOCUMENT } from '@angular/common';
import { inject, Injectable, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { PublicSiteService } from '@schoolium/data-access';
import type { PublicSite } from '@schoolium/shared/types';
import { environment } from '../../environments/environment';
import { resolveSubdomain } from './host';

export type SiteStatus = 'loading' | 'ready' | 'notfound' | 'error';

const DEV_KEY = 'schoolium-site-dev';

/** Resolves the school from the host once and holds its public site. */
@Injectable({ providedIn: 'root' })
export class SiteStore {
  private readonly api = inject(PublicSiteService);
  private readonly doc = inject(DOCUMENT);
  private readonly title = inject(Title);

  readonly status = signal<SiteStatus>('loading');
  readonly site = signal<PublicSite | null>(null);
  readonly subdomain = signal<string | null>(null);

  load(): void {
    const sub = this.detect();
    this.subdomain.set(sub);
    if (!sub) {
      this.status.set('notfound');
      return;
    }
    this.api.site(sub).subscribe({
      next: (site) => {
        this.site.set(site);
        this.status.set('ready');
        this.setTitle();
      },
      error: (e: { status?: number }) =>
        this.status.set(e?.status === 404 ? 'notfound' : 'error'),
    });
  }

  /** Page title as "<page> | <school>"; the bare school name for the home page. */
  setTitle(page?: string): void {
    const name = this.site()?.name ?? 'سایت مدرسه';
    this.title.setTitle(page ? `${page} | ${name}` : name);
  }

  private detect(): string | null {
    const win = this.doc.defaultView;
    if (!win) return null;
    if (!environment.production) {
      // Dev-only override: ?site=<subdomain>, remembered for the session.
      const q = new URLSearchParams(win.location.search).get('site');
      if (q && /^[a-z0-9-]{3,30}$/.test(q))
        win.sessionStorage.setItem(DEV_KEY, q);
      const saved = win.sessionStorage.getItem(DEV_KEY);
      const dev = saved ?? environment.devSubdomain;
      return resolveSubdomain(win.location.host, environment.baseDomain, dev);
    }
    return resolveSubdomain(win.location.host, environment.baseDomain);
  }
}
