/**
 * Host labels that must never be handed to a school: platform apps, mail/DNS
 * infrastructure and names that could be mistaken for the operator. Matched
 * case-insensitively against the full label.
 */
export const RESERVED_SUBDOMAINS: ReadonlySet<string> = new Set([
  'www',
  'dashboard',
  'api',
  'app',
  'admin',
  'panel',
  'login',
  'auth',
  'demo',
  'site',
  'sites',
  'client',
  'static',
  'assets',
  'cdn',
  'media',
  'files',
  'mail',
  'smtp',
  'imap',
  'pop',
  'ftp',
  'ns',
  'ns1',
  'ns2',
  'status',
  'docs',
  'blog',
  'help',
  'support',
  'staging',
  'test',
  'dev',
  'schoolium',
  'root',
  'localhost',
]);

/** 3–30 chars, lowercase letters/digits/hyphen, no leading/trailing hyphen. */
export const SUBDOMAIN_PATTERN = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;

export function isReservedSubdomain(label: string): boolean {
  return RESERVED_SUBDOMAINS.has(label.toLowerCase());
}
