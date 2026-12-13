import { isPlatformBrowser } from '@angular/common';
import { Injectable, InjectionToken, PLATFORM_ID, inject } from '@angular/core';
import { environment } from '../../environments/environment';
import { isSchooliumNativeApp } from './webview-env';

export type AdtraceEnvironment = 'sandbox' | 'production';

export interface AdtraceConfig {
  appToken: string;
  environment: AdtraceEnvironment;
  /** Panel event token for a successful public site-request form submission. */
  schoolRequestSubmittedEventToken?: string;
}

export interface AdtraceSdk {
  initSdk(options: { appToken: string; environment: AdtraceEnvironment }): void;
  trackEvent?(params: { eventToken: string }): Promise<void>;
}

export type AdtraceLoader = () => Promise<unknown>;

export const ADTRACE_CONFIG = new InjectionToken<AdtraceConfig>(
  'ADTRACE_CONFIG',
  {
    providedIn: 'root',
    factory: () => environment.adtrace,
  },
);

export const ADTRACE_LOADER = new InjectionToken<AdtraceLoader>(
  'ADTRACE_LOADER',
  {
    providedIn: 'root',
    factory: () => () => import('web-adtrace'),
  },
);

export const ADTRACE_USER_AGENT = new InjectionToken<string>(
  'ADTRACE_USER_AGENT',
  {
    providedIn: 'root',
    factory: () =>
      typeof navigator !== 'undefined' ? (navigator.userAgent ?? '') : '',
  },
);

function resolveSdk(mod: unknown): AdtraceSdk | null {
  if (!mod || typeof mod !== 'object') return null;
  const direct = mod as Partial<AdtraceSdk>;
  if (typeof direct.initSdk === 'function') return direct as AdtraceSdk;
  const firstDefault = (mod as { default?: unknown }).default;
  if (firstDefault && typeof firstDefault === 'object') {
    const asSdk = firstDefault as Partial<AdtraceSdk>;
    if (typeof asSdk.initSdk === 'function') return asSdk as AdtraceSdk;
    const nestedDefault = (firstDefault as { default?: unknown }).default;
    if (
      nestedDefault &&
      typeof nestedDefault === 'object' &&
      typeof (nestedDefault as Partial<AdtraceSdk>).initSdk === 'function'
    ) {
      return nestedDefault as AdtraceSdk;
    }
  }
  return null;
}

/**
 * Browser-only, once-per-page-load initializer for the Adtrace Web/PWA SDK.
 *
 * `web-adtrace` references `self` at module evaluation time, so it is loaded
 * strictly via dynamic `import('web-adtrace')` behind `isPlatformBrowser`.
 * When `appToken` is blank, the SDK is skipped with zero imports and zero
 * network requests.
 */
@Injectable({ providedIn: 'root' })
export class AdtraceService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly config = inject(ADTRACE_CONFIG);
  private readonly loadSdk = inject(ADTRACE_LOADER);
  private readonly userAgent = inject(ADTRACE_USER_AGENT);

  private initPromise: Promise<boolean> | null = null;
  private sdk: AdtraceSdk | null = null;

  init(): Promise<boolean> {
    if (this.initPromise) return this.initPromise;

    if (!isPlatformBrowser(this.platformId)) {
      return Promise.resolve(false);
    }

    if (isSchooliumNativeApp(this.userAgent)) {
      return Promise.resolve(false);
    }

    const appToken = this.config.appToken.trim();
    if (!appToken) {
      return Promise.resolve(false);
    }

    const env: AdtraceEnvironment =
      this.config.environment === 'production' ? 'production' : 'sandbox';

    this.initPromise = this.loadAndInit(appToken, env);
    return this.initPromise;
  }

  /** Fires after the site-request API accepts the form (web or native WebView bridge). */
  trackSchoolRequestSubmitted(): Promise<void> {
    const token = this.config.schoolRequestSubmittedEventToken?.trim() ?? '';
    if (!token) return Promise.resolve();
    return this.trackEvent(token);
  }

  async trackEvent(eventToken: string): Promise<void> {
    const token = eventToken.trim();
    if (!token || !isPlatformBrowser(this.platformId)) return;

    if (isSchooliumNativeApp(this.userAgent)) {
      this.postNativeAdtraceEvent(token);
      return;
    }

    const ready = await this.init();
    if (!ready) return;

    const sdk = await this.resolveLoadedSdk();
    if (!sdk?.trackEvent) return;

    try {
      await sdk.trackEvent({ eventToken: token });
    } catch {
      // Analytics must never break UX.
    }
  }

  private postNativeAdtraceEvent(eventToken: string): void {
    try {
      const bridge = (
        window as unknown as Record<
          string,
          { postMessage?: (message: string) => void }
        >
      )['SchooliumAdtrace'];
      bridge?.postMessage?.(eventToken);
    } catch {
      // No-op outside the Flutter WebView.
    }
  }

  private async resolveLoadedSdk(): Promise<AdtraceSdk | null> {
    if (this.sdk) return this.sdk;
    try {
      const mod = await this.loadSdk();
      this.sdk = resolveSdk(mod);
      return this.sdk;
    } catch {
      return null;
    }
  }

  private async loadAndInit(
    appToken: string,
    env: AdtraceEnvironment,
  ): Promise<boolean> {
    try {
      const mod = await this.loadSdk();
      const sdk = resolveSdk(mod);
      if (!sdk) return false;
      this.sdk = sdk;
      sdk.initSdk({ appToken, environment: env });
      return true;
    } catch {
      return false;
    }
  }
}
