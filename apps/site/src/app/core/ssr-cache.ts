import {
  Injectable,
  PendingTasks,
  PLATFORM_ID,
  TransferState,
  inject,
  makeStateKey,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

const STATE_PREFIX = 'schoolium.ssr.';

/**
 * Moves server-fetched data from the prerender into the browser via
 * TransferState, and keeps the prerenderer waiting for in-flight fetches via
 * PendingTasks.
 *
 * Error results (e.g. when the API is unreachable during build-time prerender)
 * are never persisted into TransferState, so the browser always fetches fresh
 * data on load instead of displaying permanent build-time errors.
 */
@Injectable({ providedIn: 'root' })
export class SsrCache {
  private readonly transfer = inject(TransferState);
  private readonly tasks = inject(PendingTasks);
  readonly isServer = !isPlatformBrowser(inject(PLATFORM_ID));

  private readonly serverMemo = new Map<string, Promise<unknown>>();

  private raw<T>(key: string): T | undefined {
    const stateKey = makeStateKey<T>(`${STATE_PREFIX}${key}`);
    return this.transfer.hasKey(stateKey)
      ? this.transfer.get(stateKey, undefined as T)
      : undefined;
  }

  peek<T>(key: string): T | undefined {
    const value = this.raw<unknown>(key);
    if (isFailedApiResult(value)) return undefined;
    if (isApiResult(value)) {
      return value.data as T;
    }
    return value as T | undefined;
  }

  async resolve<R>(key: string, load: () => PromiseLike<R> | R): Promise<R> {
    if (!this.isServer) {
      const cached = this.raw<R>(key);
      if (cached !== undefined && !isFailedApiResult(cached)) {
        return cached;
      }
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
      if (!isFailedApiResult(value)) {
        this.transfer.set(makeStateKey<R>(`${STATE_PREFIX}${key}`), value);
      }
      return value;
    } finally {
      done();
    }
  }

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

function isApiResult(
  value: unknown,
): value is { data: unknown; error: unknown } {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;
  const keys = Object.keys(value);
  return (
    keys.includes('data') &&
    keys.includes('error') &&
    keys.every((k) => k === 'data' || k === 'error' || k === 'count')
  );
}

function isFailedApiResult(value: unknown): boolean {
  return isApiResult(value) && (value.error != null || value.data == null);
}
