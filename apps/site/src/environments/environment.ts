export const environment = {
  production: false,
  // Relative base so the Nx dev-server proxy forwards /api -> http://localhost:3000/api.
  apiUrl: '/api',
  // Platform base domain; the school is the first host label under it.
  baseDomain: 'schoolium.ir',
  // Dev only: fallback school subdomain when the host is not under baseDomain
  // (localhost). Override per session with ?site=<subdomain>.
  devSubdomain: 'rajaei',
};
