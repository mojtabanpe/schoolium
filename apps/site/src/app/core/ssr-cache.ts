import { Injectable, PendingTasks, PLATFORM_ID, TransferState, inject, makeStateKey } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

/**
 * Moves server-fetched data from the prerender into the browser via
 * TransferState, and keeps the prerenderer waiting for in-flight fetches via
 * PendingTasks.
 *
 * Usage pattern in a component:
 * - constructor: `peek()` the key; on a hit apply the data synchronously so the
 *   first client render matches the prerendered DOM (no NG0500), on a miss call
 *   the async load — that also covers in-app navigation and route-param changes.
 * - load(): wrap the `database` query in `resolve()`. On the server the query
 *   runs (with the app held unstable) and its result is stored; on the browser
 *   a cache hit short-circuits the network call.
 *
 * Keys must be deterministic per query: include the table, the limit and every
 * route parameter the query uses.
 */
@Injectable({ providedIn: 'root' })
export class SsrCache {
  private readonly transfer = inject(TransferState);
  private readonly tasks = inject(PendingTasks);
  readonly isServer = !isPlatformBrowser(inject(PLATFORM_ID));

  /**
   * Prerendering renders ~50 routes in one process; without memoization the
   * navbar/footer/promo of every page re-query the API and the burst trips
   * the API's 300 req/min limiter. Keys are deterministic per query, so the
   * first fetch of a key answers every later caller in the same build.
   */
  private readonly serverMemo = new Map<string, Promise<unknown>>();

  /** The stored value exactly as `resolve` saved it (an ApiResult for database queries). */
  private raw<T>(key: string): T | undefined {
    const stateKey = makeStateKey<T>(`gam.ssr.${key}`);
    return this.transfer.hasKey(stateKey) ? this.transfer.get(stateKey, undefined as T) : undefined;
  }

  /**
   * Synchronous cache read, for the hydration-safe first render. Components peek
   * for the row(s) they render, so a stored database ApiResult `{ data, error }`
   * is unwrapped to its `data`; an error or empty result counts as a miss, so the
   * component falls back to a live load. Plain values (merged settings, promos)
   * are returned as stored.
   */
  peek<T>(key: string): T | undefined {
    const value = this.raw<unknown>(key);
    if (isApiResult(value)) {
      return value.error != null || value.data == null ? undefined : (value.data as T);
    }
    return value as T | undefined;
  }

  /**
   * Wraps one data load. On the server it runs the load (registered as a pending
   * task so prerendering waits for it) and stores the result for the browser.
   * On the browser a stored result is served synchronously-ish without a
   * network call.
   *
   * `load` may return a thenable (the DataClient's QueryBuilder is
   * PromiseLike, not a Promise) or a plain value.
   *
   * On the server, an ApiResult carrying an error is retried; a page that
   * keeps failing prerenders empty rather than failing the build.
   */
  async resolve<R>(key: string, load: () => PromiseLike<R> | R): Promise<R> {
    if (!this.isServer) {
      const cached = this.raw<R>(key);
      if (cached !== undefined) return cached;
      return await load();
    }
    const done = this.tasks.add();
    try {
      let shared = this.serverMemo.get(key) as Promise<R> | undefined;
      if (!shared) {
        shared = (async () => {
          let value = await load();
          for (const backoffMs of [1500, 3000]) {
            if (!this.isRateLimited(value)) break;
            await new Promise((resolve) => setTimeout(resolve, backoffMs));
            value = await load();
          }
          return value;
        })();
        this.serverMemo.set(key, shared);
      }
      const value = await shared;
      this.transfer.set(makeStateKey<R>(`gam.ssr.${key}`), value);
      return value;
    } finally {
      done();
    }
  }

  /** true when the value is an ApiResult rejected by the API's rate limiter */
  private isRateLimited(value: unknown): boolean {
    if (typeof value !== 'object' || value === null || !('error' in value)) {
      return false;
    }
    const error = (value as { error: unknown }).error;
    return (
      typeof error === 'object' &&
      error !== null &&
      'message' in error &&
      String((error as { message: unknown }).message).includes('بیش از حد')
    );
  }
}

/** The DataClient's query result shape: `data` and `error` (plus an optional `count`). */
function isApiResult(value: unknown): value is { data: unknown; error: unknown } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return keys.includes('data') && keys.includes('error') && keys.every((k) => k === 'data' || k === 'error' || k === 'count');
}
