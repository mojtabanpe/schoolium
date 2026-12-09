import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, Router } from '@angular/router';
import {
  SwUpdate,
  UnrecoverableStateEvent,
  VersionEvent,
} from '@angular/service-worker';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHUNK_RELOAD_STORAGE_KEY,
  PWA_RELOAD,
  PWA_USER_AGENT,
  PwaUpdateService,
  clearChunkReloadFlag,
  handleChunkLoadNavigationError,
  isChunkLoadError,
} from './pwa-update.service';

describe('PwaUpdateService & chunk load recovery', () => {
  const originalServiceWorker = Object.getOwnPropertyDescriptor(
    navigator,
    'serviceWorker',
  );
  const originalCaches = Object.getOwnPropertyDescriptor(globalThis, 'caches');

  let unregisterMock: ReturnType<typeof vi.fn>;
  let deleteCacheMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    unregisterMock = vi.fn().mockResolvedValue(true);
    deleteCacheMock = vi.fn().mockResolvedValue(true);

    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistrations: vi
          .fn()
          .mockResolvedValue([{ unregister: unregisterMock }]),
      },
    });

    Object.defineProperty(globalThis, 'caches', {
      configurable: true,
      value: {
        keys: vi.fn().mockResolvedValue(['ngsw:db:control', 'ngsw:assets']),
        delete: deleteCacheMock,
      },
    });
  });

  afterEach(() => {
    if (originalServiceWorker) {
      Object.defineProperty(navigator, 'serviceWorker', originalServiceWorker);
    } else {
      delete (navigator as unknown as Record<string, unknown>)['serviceWorker'];
    }

    if (originalCaches) {
      Object.defineProperty(globalThis, 'caches', originalCaches);
    } else {
      delete (globalThis as unknown as Record<string, unknown>)['caches'];
    }
    vi.restoreAllMocks();
  });

  it('unregisters SW, clears caches, and reloads once on swUpdate.unrecoverable', async () => {
    const versionUpdates = new Subject<VersionEvent>();
    const unrecoverable = new Subject<UnrecoverableStateEvent>();
    const routerEvents = new Subject<unknown>();
    const reload = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: PWA_RELOAD, useValue: reload },
        { provide: PWA_USER_AGENT, useValue: 'Mozilla/5.0 Chrome/130.0' },
        { provide: Router, useValue: { events: routerEvents.asObservable() } },
        {
          provide: SwUpdate,
          useValue: {
            isEnabled: true,
            versionUpdates: versionUpdates.asObservable(),
            unrecoverable: unrecoverable.asObservable(),
            activateUpdate: vi.fn().mockResolvedValue(true),
            checkForUpdate: vi.fn().mockResolvedValue(false),
          },
        },
      ],
    });

    const service = TestBed.inject(PwaUpdateService);
    service.init();

    unrecoverable.next({
      type: 'UNRECOVERABLE_STATE',
      reason: 'hash mismatch',
    });
    unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'duplicate' });

    await vi.waitFor(() => {
      expect(reload).toHaveBeenCalledTimes(1);
    });

    expect(unregisterMock).toHaveBeenCalledTimes(1);
    expect(deleteCacheMock).toHaveBeenCalledWith('ngsw:db:control');
    expect(deleteCacheMock).toHaveBeenCalledWith('ngsw:assets');
  });

  it('keeps native WebView path intact: unregisters SW and skips SwUpdate listeners', async () => {
    const versionUpdates = new Subject<VersionEvent>();
    const unrecoverable = new Subject<UnrecoverableStateEvent>();
    const reload = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: PWA_RELOAD, useValue: reload },
        {
          provide: PWA_USER_AGENT,
          useValue:
            'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 SchooliumApp/1.0.0',
        },
        {
          provide: SwUpdate,
          useValue: {
            isEnabled: true,
            versionUpdates: versionUpdates.asObservable(),
            unrecoverable: unrecoverable.asObservable(),
            activateUpdate: vi.fn().mockResolvedValue(true),
            checkForUpdate: vi.fn().mockResolvedValue(false),
          },
        },
      ],
    });

    const service = TestBed.inject(PwaUpdateService);
    service.init();

    unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'ignored' });

    await vi.waitFor(() => {
      expect(unregisterMock).toHaveBeenCalledTimes(1);
    });
    expect(reload).not.toHaveBeenCalled();
  });

  it('clears the chunk reload guard flag after a successful NavigationEnd', () => {
    const routerEvents = new Subject<unknown>();
    window.sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, '1');

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: PWA_USER_AGENT, useValue: 'Mozilla/5.0 Chrome/130.0' },
        { provide: Router, useValue: { events: routerEvents.asObservable() } },
        { provide: SwUpdate, useValue: { isEnabled: false } },
      ],
    });

    const service = TestBed.inject(PwaUpdateService);
    service.init();

    routerEvents.next(new NavigationEnd(1, '/login', '/login'));
    expect(window.sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY)).toBeNull();
  });

  it('detects dynamic import and ChunkLoadError failures and ignores normal errors', () => {
    expect(
      isChunkLoadError(
        new TypeError(
          'Failed to fetch dynamically imported module: https://dashboard.schoolium.ir/chunk-ABC.js',
        ),
      ),
    ).toBe(true);
    expect(
      isChunkLoadError({
        name: 'ChunkLoadError',
        message: 'Loading chunk 12 failed',
      }),
    ).toBe(true);
    expect(
      isChunkLoadError({
        rejection: new Error('Importing a module script failed.'),
      }),
    ).toBe(true);
    expect(isChunkLoadError(new Error('Unauthorized'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it('performs at most one guarded hard reload on lazy chunk load error', async () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    const clearCaches = vi.fn().mockResolvedValue(undefined);
    const reload = vi.fn();

    const chunkErr = new TypeError(
      'Failed to fetch dynamically imported module: https://dashboard.schoolium.ir/chunk-XYZ.js',
    );

    const first = await handleChunkLoadNavigationError(chunkErr, {
      storage,
      clearCaches,
      reload,
    });
    const second = await handleChunkLoadNavigationError(chunkErr, {
      storage,
      clearCaches,
      reload,
    });

    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(clearCaches).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(store.get(CHUNK_RELOAD_STORAGE_KEY)).toBe('1');

    // Non-chunk error never triggers reload even after flag is cleared.
    clearChunkReloadFlag(storage);
    const ignored = await handleChunkLoadNavigationError(
      new Error('404 Not Found'),
      { storage, clearCaches, reload },
    );
    expect(ignored).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
