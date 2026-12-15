import { environment } from '../../environments/environment';
import { resolveSiteOrigin } from './site-profile.service';

describe('SiteProfileService helpers', () => {
  const envSnapshot = { ...environment };

  afterEach(() => {
    Object.assign(environment, envSnapshot);
  });

  it('resolveSiteOrigin uses demo production URL on server for demo profile', () => {
    environment.siteProfile = 'demo';
    environment.productionAppUrl = 'https://demo.schoolium.ir';
    const doc = { defaultView: null } as Document;
    expect(resolveSiteOrigin(doc, false)).toBe('https://demo.schoolium.ir');
  });

  it('resolveSiteOrigin uses document host for school profile on server', () => {
    environment.siteProfile = 'school';
    environment.productionAppUrl = '';
    const doc = {
      defaultView: {
        location: {
          protocol: 'https:',
          host: 'habib-jiroft.schoolium.ir',
          origin: 'https://habib-jiroft.schoolium.ir',
        },
      },
    } as unknown as Document;
    expect(resolveSiteOrigin(doc, false)).toBe(
      'https://habib-jiroft.schoolium.ir',
    );
  });
});
