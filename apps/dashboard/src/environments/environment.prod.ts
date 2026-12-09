export const environment = {
  production: true,
  /** where the `room` app is deployed — invite links are built from this */
  roomAppUrl: 'https://room.schoolium.ir',
  apiUrl: '/api',
  adtrace: {
    appToken: 'n7wkiisknd53',
    environment: 'production' as const,
  },
};
