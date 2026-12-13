export const environment = {
  production: true,
  // Same-origin: nginx proxies /api to the backend container.
  apiUrl: '/api',
  // Dashboard app origin (one-click demo entry lives at /demo there).
  dashboardUrl: 'https://dashboard.schoolium.ir',
  // Public school site demo origin.
  siteDemoUrl: 'https://demo.schoolium.ir',
  // Adtrace Web/PWA SDK config (empty appToken disables the SDK cleanly).
  adtrace: {
    appToken: 'n7wkiisknd53',
    environment: 'production' as 'sandbox' | 'production',
    schoolRequestSubmittedEventToken: '3zbopg',
  },
};
