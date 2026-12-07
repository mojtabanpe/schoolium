export const environment = {
  production: false,
  // Relative base so the Nx dev-server proxy forwards /api -> http://localhost:3000/api.
  apiUrl: '/api',
  // Dashboard app origin (one-click demo entry lives at /demo there).
  dashboardUrl: 'http://localhost:4201',
  // Public school site demo origin.
  siteDemoUrl: 'http://localhost:4202',
};
