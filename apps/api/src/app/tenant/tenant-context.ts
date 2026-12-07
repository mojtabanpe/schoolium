import { AsyncLocalStorage } from 'node:async_hooks';

const tenantStorage = new AsyncLocalStorage<string | undefined>();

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
