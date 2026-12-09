export const environment = {
  production: false,
  /** where the `room` app is served — invite links are built from this */
  roomAppUrl: 'http://localhost:4203',
  apiUrl: 'http://localhost:3000/api',
  adtrace: {
    appToken: 'n7wkiisknd53',
    environment: 'sandbox' as const,
  },
};
