/** Subdomains that cannot be assigned to a school tenant (nginx / product routes). */
export const RESERVED_SUBDOMAINS = new Set([
  'www',
  'api',
  'dashboard',
  'room',
  'admin',
  'demo',
]);
