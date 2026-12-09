import { isPlatformBrowser } from '@angular/common';
import { Injectable, InjectionToken, PLATFORM_ID, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { filter } from 'rxjs';
import { isSchooliumNativeApp } from './webview-env';

export const CHUNK_RELOAD_STORAGE_KEY = 'schoolium:chunk-reload-attempted';

const CHUNK_LOAD_ERROR_PATTERNS: readonly RegExp[] = [
  /ChunkLoadError/i,
  /Failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /Importing a module script failed/i,
  /Loading chunk [\w-]+ failed/i,
];

export const PWA_RELOAD = new InjectionToken<() => void>('PWA_RELOAD', {
  factory: () => () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  },
});

export const PWA_USER_AGENT = new InjectionToken<string | undefined>(
  'PWA_USER_AGENT',
  {
    factory: () => undefined,
  },
);

export function isChunkLoadError(error: unknown): boolean {
  if (!error) {
    return false;
  }

  const candidates: string[] = [];
  const collect = (value: unknown): void => {
    if (typeof value === 'string') {
      candidates.push(value);
      return;
    }
    if (typeof value === 'object' && value !== null) {
      const record = value as Record<string, unknown>;
      if (typeof record['name'] === 'string') {
        candidates.push(record['name']);
      }
      if (typeof record['message'] === 'string') {
        candidates.push(record['message']);
      }
      if (record['rejection'] && record['rejection'] !== value) {
        collect(record['rejection']);
      }
      if (record['error'] && record['error'] !== value) {
        collect(record['error']);
      }
    }
  };

  collect(error);
  return candidates.some((text) =>
    CHUNK_LOAD_ERROR_PATTERNS.some((pattern) => pattern.test(text)),
  );
}

export async function unregisterServiceWorkers(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => r.unregister()));
  } catch {
    // Best-effort cleanup.
  }
}

export async function clearAllCaches(): Promise<void> {
  if (typeof caches === 'undefined' || typeof caches.keys !== 'function') {
    return;
  }
  try {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
  } catch {
    // Best-effort cleanup.
  }
}

export async function clearSwAndCaches(): Promise<void> {
  await Promise.all([unregisterServiceWorkers(), clearAllCaches()]);
}

export interface ChunkReloadDeps {
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  clearCaches?: () => Promise<void>;
  reload?: () => void;
}

export async function handleChunkLoadNavigationError(
  error: unknown,
  deps?: ChunkReloadDeps,
): Promise<boolean> {
  if (!isChunkLoadError(error)) {
    return false;
  }

  let storage: Pick<Storage, 'getItem' | 'setItem'> | null = null;
  if (deps && 'storage' in deps) {
    storage = deps.storage ?? null;
  } else if (typeof window !== 'undefined') {
    try {
      storage = window.sessionStorage;
    } catch {
      storage = null;
    }
  }

  // Require sessionStorage so we can guarantee at most one automatic reload.
  if (!storage) {
    return false;
  }

  try {
    if (storage.getItem(CHUNK_RELOAD_STORAGE_KEY) === '1') {
      return false;
    }
    storage.setItem(CHUNK_RELOAD_STORAGE_KEY, '1');
  } catch {
    return false;
  }

  try {
    await (deps?.clearCaches ?? clearSwAndCaches)();
  } catch {
    // Continue to reload even if cache cleanup fails.
  }

  const reload =
    deps?.reload ??
    (() => {
      if (typeof window !== 'undefined') {
        window.location.reload();
      }
    });
  reload();
  return true;
}

export function clearChunkReloadFlag(
  storage?: Pick<Storage, 'removeItem'> | null,
): void {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.sessionStorage
          : null;
    target?.removeItem(CHUNK_RELOAD_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Handles soft reloads when a new Angular Service Worker build is ready,
 * recovers from unrecoverable SW cache states, and ensures no stale Service
 * Worker remains registered inside the Schoolium native Android WebView.
 */
@Injectable({ providedIn: 'root' })
export class PwaUpdateService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly swUpdate = inject(SwUpdate, { optional: true });
  private readonly router = inject(Router, { optional: true });
  private readonly reload = inject(PWA_RELOAD);
  private readonly userAgent = inject(PWA_USER_AGENT);

  private initialized = false;
  private recovering = false;

  init(): void {
    if (this.initialized || !isPlatformBrowser(this.platformId)) {
      return;
    }
    this.initialized = true;

    if (isSchooliumNativeApp(this.userAgent)) {
      void unregisterServiceWorkers();
      return;
    }

    this.router?.events
      .pipe(filter((evt): evt is NavigationEnd => evt instanceof NavigationEnd))
      .subscribe(() => {
        clearChunkReloadFlag();
      });

    if (!this.swUpdate?.isEnabled) {
      return;
    }

    this.swUpdate.versionUpdates
      .pipe(
        filter((evt): evt is VersionReadyEvent => evt.type === 'VERSION_READY'),
      )
      .subscribe(() => {
        void this.swUpdate?.activateUpdate().then(() => {
          this.reload();
        });
      });

    this.swUpdate.unrecoverable.subscribe(() => {
      if (this.recovering) {
        return;
      }
      this.recovering = true;
      void clearSwAndCaches().finally(() => {
        this.reload();
      });
    });

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          void this.swUpdate?.checkForUpdate().catch(() => undefined);
        }
      });
    }
  }
}
