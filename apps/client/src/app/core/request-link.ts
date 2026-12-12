/**
 * `/?request=1` opens the site-request dialog on the landing page. A query param
 * (not a path) keeps the prerendered `/`, its canonical and the sitemap as is.
 */
export const REQUEST_PARAM = 'request';
export const REQUEST_QUERY = { [REQUEST_PARAM]: '1' } as const;
