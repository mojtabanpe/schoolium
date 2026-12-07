import type { NavigationError } from '@angular/router';

const RETRY_KEY_PREFIX = 'gam-room-nav-retry:';

export interface NavigationRecoveryEnv {
  replaceState: (url: string) => void;
  reloadTo: (url: string) => void;
  getRetryFlag: (key: string) => string | null;
  setRetryFlag: (key: string, value: string) => void;
  schedule: (fn: () => void) => void;
}

/**
 * Detects dynamic import / chunk-load failures (e.g. flaky mobile network or a
 * stale `index.html` referencing old chunk hashes right after a deploy).
 */
export function isChunkLoadError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : typeof error === 'string'
        ? error
        : '';
  return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(
    message,
  );
}

/**
 * Angular's router resets the address bar to `/` (`resetUrlToCurrentUrlTree`)
 * when an initial lazy-route navigation fails. For a student opening
 * `/m/<slug>?v=2`, that silently wipes the meeting slug so hitting Refresh
 * lands them on the manual "شناسهٔ جلسه" page instead of their class.
 *
 * Keep the target `/m/...` URL intact, and on a chunk-load error reload once
 * to pick up fresh assets.
 */
export function recoverRoomNavigationError(
  navError: Pick<NavigationError, 'url' | 'error'>,
  env: NavigationRecoveryEnv = defaultEnv(),
): boolean {
  const targetUrl = navError.url;
  if (!targetUrl || !targetUrl.startsWith('/m/')) return false;

  const key = `${RETRY_KEY_PREFIX}${targetUrl}`;
  if (isChunkLoadError(navError.error)) {
    let canReload = false;
    try {
      const alreadyRetried = env.getRetryFlag(key) === '1';
      if (!alreadyRetried) {
        env.setRetryFlag(key, '1');
        canReload = true;
      }
    } catch {
      // Private browsing / restricted storage: never reload without a durable guard;
      // fall through to preserve `/m/<slug>` via replaceState.
      canReload = false;
    }
    if (canReload) {
      env.reloadTo(targetUrl);
      return true;
    }
  }

  // Restore `/m/<slug>` after Angular's synchronous `resetUrlToCurrentUrlTree()`
  // so a manual Refresh still reloads the class link instead of `/`.
  env.schedule(() => {
    try {
      env.replaceState(targetUrl);
    } catch {
      // Ignore History API errors.
    }
  });
  return false;
}

function defaultEnv(): NavigationRecoveryEnv {
  return {
    replaceState: (url) => globalThis.history?.replaceState(null, '', url),
    reloadTo: (url) => globalThis.location?.replace(url),
    getRetryFlag: (key) => {
      const storage = globalThis.sessionStorage;
      if (!storage) throw new Error('sessionStorage unavailable');
      return storage.getItem(key);
    },
    setRetryFlag: (key, value) => {
      const storage = globalThis.sessionStorage;
      if (!storage) throw new Error('sessionStorage unavailable');
      storage.setItem(key, value);
    },
    schedule: (fn) => queueMicrotask(fn),
  };
}
