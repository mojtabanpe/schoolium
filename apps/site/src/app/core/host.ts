/**
 * Resolve which school's site a request is for, from the browser host.
 * `my-school.schoolium.ir` → `my-school`. Only a single label directly under
 * `baseDomain` counts. Hosts outside `baseDomain` (localhost, IPs, previews)
 * use `devSubdomain` — configured only in the development environment.
 */
export function resolveSubdomain(
  host: string,
  baseDomain: string,
  devSubdomain = '',
): string | null {
  const h = host.toLowerCase().split(':')[0];
  const suffix = `.${baseDomain.toLowerCase()}`;
  if (h.endsWith(suffix)) {
    const label = h.slice(0, -suffix.length);
    return /^[a-z0-9][a-z0-9-]*$/.test(label) ? label : null;
  }
  return devSubdomain || null;
}
