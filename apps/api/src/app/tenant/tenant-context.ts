import { AsyncLocalStorage } from 'node:async_hooks';

const tenantStorage = new AsyncLocalStorage<string | undefined>();
const txStorage = new AsyncLocalStorage<unknown>();

/** Run `fn` with an authoritative `schoolId` bound to the current async context. */
export function runWithSchoolId<T>(
  schoolId: string | undefined,
  fn: () => T,
): T {
  return tenantStorage.run(schoolId, fn);
}

/** Read the authoritative `schoolId` for the current request, or `undefined` outside a tenant scope. */
export function getCurrentSchoolId(): string | undefined {
  return tenantStorage.getStore();
}

/** Bind an interactive Prisma transaction client to the current async context. */
export function runWithTxClient<T>(tx: unknown, fn: () => T): T {
  return txStorage.run(tx, fn);
}

/** Read the active interactive Prisma transaction client, if inside `$transaction(async (tx) => ...)`. */
export function getCurrentTxClient<T = unknown>(): T | undefined {
  return txStorage.getStore() as T | undefined;
}
