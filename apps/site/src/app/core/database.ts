import { DataClient } from '@schoolium/data-client';
import { environment } from '../../environments/environment';
import { devSchoolSubdomainHeader } from './site-profile.service';

/**
 * On the server (prerender at build time) a relative `/api` cannot be fetched,
 * so the base URL comes from the `SCHOOLIUM_PRERENDER_API_URL` env var, defaulting to
 * the production demo origin. School-profile builds skip prerender.
 */
const processRef = (
  globalThis as { process?: { env?: Record<string, string | undefined> } }
).process;

class TenantAwareDataClient extends DataClient {
  override send<T = unknown>(
    options: Parameters<DataClient['send']>[0],
  ): Promise<import('@schoolium/data-client').ApiResult<T>> {
    const extra = devSchoolSubdomainHeader();
    if (!extra) {
      return super.send(options);
    }
    return super.send({
      ...options,
      headers: { ...extra, ...options.headers },
    });
  }
}

export const database = new TenantAwareDataClient(
  processRef?.env?.['SCHOOLIUM_PRERENDER_API_URL'] ??
    (processRef && environment.siteProfile === 'demo'
      ? 'https://demo.schoolium.ir/api'
      : environment.apiUrl),
);
