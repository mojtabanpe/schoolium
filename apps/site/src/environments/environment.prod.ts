export const environment = {
  production: true,
  // Same-origin: nginx proxies /api to the backend container.
  apiUrl: '/api',
  baseDomain: 'schoolium.ir',
  // No dev override in production: an unknown host shows "site not found".
  devSubdomain: '',
};
