export type SiteProfile = 'demo' | 'school';

export interface SiteEnvironment {
  production: boolean;
  siteProfile: SiteProfile;
  apiUrl: string;
  localAppUrl: string;
  localDashboardUrl: string;
  productionAppUrl: string;
  productionDashboardUrl: string;
}
