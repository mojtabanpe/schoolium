/**
 * Link targets stored by the dashboard (slides, promos) come in two shapes: an
 * in-site destination like `/#news` or `/preregister`, and an absolute address.
 * These split one into the pieces `routerLink` / `fragment` want.
 */

/** an absolute address leaves the site, so it should open in a new tab */
export function isExternalLink(url: string): boolean {
  return (
    /^(https?:)?\/\//i.test(url) ||
    url.startsWith('mailto:') ||
    url.startsWith('tel:')
  );
}

/** `/#news` -> `/`, `/preregister` -> `/preregister` */
export function linkPath(url: string): string {
  return url.split('#')[0] || '/';
}

/** `/#news` -> `news`, anything without a hash -> undefined */
export function linkFragment(url: string): string | undefined {
  return url.split('#')[1] || undefined;
}
