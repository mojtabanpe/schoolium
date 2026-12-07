import { DataClient } from '@schoolium/data-client';
import { environment } from '../../environments/environment';

/**
 * On the server (prerender at build time) a relative `/api` cannot be fetched,
 * so the base URL comes from the `SCHOOLIUM_PRERENDER_API_URL` env var, defaulting to
 * the production origin. In the browser `process` does not exist and the
 * relative URL (same-origin proxy) is kept.
 */
const processRef = (
  globalThis as { process?: { env?: Record<string, string | undefined> } }
).process;

export const database = new DataClient(
  processRef?.env?.['SCHOOLIUM_PRERENDER_API_URL'] ??
    (processRef ? 'https://demo.schoolium.ir/api' : environment.apiUrl),
);
