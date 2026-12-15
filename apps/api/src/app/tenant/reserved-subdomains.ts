/** Hostnames used by nginx / product apps — not school tenant subdomains. */
export const TENANT_RESERVED_SUBDOMAINS = new Set([
  'www',
  'api',
  'dashboard',
  'room',
  'admin',
]);

/**
 * Extra labels blocked when provisioning a new school (e.g. avoid clashing with
 * the public marketing/demo site subdomain). Not used by {@link TenantService}.
 */
export const PROVISION_RESERVED_SUBDOMAINS = new Set([
  ...TENANT_RESERVED_SUBDOMAINS,
  'demo',
]);
