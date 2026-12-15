import { DOCUMENT } from '@angular/common';
import {
  Injectable,
  PLATFORM_ID,
  computed,
  inject,
  signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { environment } from '../../environments/environment';

export type SiteLoadState = 'loading' | 'ready' | 'not_found' | 'error';

export interface SiteSchoolContext {
  subdomain: string;
  name: string;
  city: string | null;
  published: boolean;
  isDemo: boolean;
}

@Injectable({ providedIn: 'root' })
export class SiteProfileService {
  private readonly doc = inject(DOCUMENT);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly isDemoProfile = environment.siteProfile === 'demo';

  readonly loadState = signal<SiteLoadState>(
    this.isDemoProfile ? 'ready' : 'loading',
  );
  readonly context = signal<SiteSchoolContext | null>(null);

  readonly siteOrigin = computed(() =>
    resolveSiteOrigin(this.doc, this.isBrowser),
  );

  /** Sample pages with hardcoded demo copy — hidden on real schools. */
  readonly showsDemoSamplePages = computed(() => this.isDemoProfile);

  async bootstrap(): Promise<void> {
    if (this.isDemoProfile) {
      this.loadState.set('ready');
      return;
    }
    this.loadState.set('loading');
    try {
      const res = await fetch(`${environment.apiUrl}/public/site-context`, {
        credentials: 'same-origin',
        headers: buildDevHostHeaders(this.doc),
      });
      if (res.status === 404) {
        this.loadState.set('not_found');
        return;
      }
      if (!res.ok) {
        this.loadState.set('error');
        return;
      }
      const body = (await res.json()) as SiteSchoolContext;
      this.context.set(body);
      this.loadState.set('ready');
    } catch {
      this.loadState.set('error');
    }
  }
}

export function resolveSiteOrigin(doc: Document, isBrowser: boolean): string {
  if (environment.siteProfile === 'demo' && environment.productionAppUrl) {
    if (!isBrowser) {
      return environment.productionAppUrl.replace(/\/$/, '');
    }
  }
  if (isBrowser && typeof location !== 'undefined') {
    return location.origin;
  }
  const host = doc.defaultView?.location?.host;
  if (host) {
    return `${doc.defaultView?.location?.protocol ?? 'https:'}//${host}`;
  }
  return '';
}

/** Dev servers lack a school subdomain — forward the intended host label to the API. */
export function buildDevHostHeaders(
  doc: Document,
): Record<string, string> | undefined {
  if (environment.production) return undefined;
  return devSchoolSubdomainHeaderFromHost(
    doc.defaultView?.location?.hostname ?? '',
  );
}

export function devSchoolSubdomainHeader(): Record<string, string> | undefined {
  if (environment.production) return undefined;
  if (typeof location === 'undefined') return undefined;
  return devSchoolSubdomainHeaderFromHost(location.hostname);
}

function devSchoolSubdomainHeaderFromHost(
  host: string,
): Record<string, string> | undefined {
  const match =
    host.match(/^([a-z0-9-]+)\.localhost$/i) ??
    host.match(/^([a-z0-9-]+)\.schoolium\.ir$/i);
  const sub = match?.[1];
  if (sub && sub !== 'www') {
    return { 'X-School-Subdomain': sub };
  }
  return undefined;
}
