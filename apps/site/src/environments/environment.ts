import type { SiteEnvironment } from './environment.types';

export const environment: SiteEnvironment = {
  production: false,
  siteProfile: 'demo',
  apiUrl: 'http://localhost:3000/api',
  localAppUrl: 'http://localhost:4202',
  localDashboardUrl: 'http://localhost:4201',
  productionAppUrl: 'https://demo.schoolium.ir',
  productionDashboardUrl: 'https://dashboard.schoolium.ir',
};
