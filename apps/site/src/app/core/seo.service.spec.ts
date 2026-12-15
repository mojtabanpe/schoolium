import { TestBed } from '@angular/core/testing';
import { Meta, Title } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { DEMO_SITE_NAME, SeoService } from './seo.service';
import { SiteProfileService } from './site-profile.service';
import { SiteThemeService } from './site-theme.service';

describe('SeoService', () => {
  it('uses demo site name on demo profile', () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: SiteProfileService,
          useValue: {
            isDemoProfile: true,
            loadState: () => 'ready',
            siteOrigin: () => 'https://demo.schoolium.ir',
            context: () => null,
          },
        },
        {
          provide: SiteThemeService,
          useValue: { config: () => ({ schoolName: '' }) },
        },
      ],
    });
    const seo = TestBed.inject(SeoService);
    const title = TestBed.inject(Title);
    seo.setPage();
    expect(title.getTitle()).toContain(DEMO_SITE_NAME);
  });

  it('uses school host on school profile', () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: SiteProfileService,
          useValue: {
            isDemoProfile: false,
            loadState: () => 'ready',
            siteOrigin: () => 'https://habib-jiroft.schoolium.ir',
            context: () => ({
              subdomain: 'habib-jiroft',
              name: 'مدرسه حبیب',
              city: 'جیرفت',
              published: true,
              isDemo: false,
            }),
          },
        },
        {
          provide: SiteThemeService,
          useValue: { config: () => ({ schoolName: 'مدرسه حبیب' }) },
        },
      ],
    });
    const seo = TestBed.inject(SeoService);
    const meta = TestBed.inject(Meta);
    seo.setPage();
    expect(meta.getTag('property="og:url"')?.content).toBe(
      'https://habib-jiroft.schoolium.ir/',
    );
    expect(meta.getTag('property="og:image"')).toBeNull();
  });

  it('sets noindex shell for unknown host', () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: SiteProfileService,
          useValue: {
            isDemoProfile: false,
            loadState: () => 'not_found',
            siteOrigin: () => '',
            context: () => null,
          },
        },
        {
          provide: SiteThemeService,
          useValue: { config: () => ({ schoolName: '' }) },
        },
      ],
    });
    const seo = TestBed.inject(SeoService);
    const meta = TestBed.inject(Meta);
    seo.setUnavailableShell();
    expect(meta.getTag('name="robots"')?.content).toBe('noindex, nofollow');
    expect(TestBed.inject(Title).getTitle()).toContain('نشانی یافت نشد');
  });
});
