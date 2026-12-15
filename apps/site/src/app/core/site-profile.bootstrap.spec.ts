import { TestBed } from '@angular/core/testing';
import { DOCUMENT } from '@angular/common';
import { environment } from '../../environments/environment';
import { SiteProfileService } from './site-profile.service';

describe('SiteProfileService.bootstrap', () => {
  const envSnapshot = { ...environment };

  afterEach(() => {
    Object.assign(environment, envSnapshot);
    vi.unstubAllGlobals();
  });

  it('sets not_found only when site-context returns 404', async () => {
    environment.siteProfile = 'school';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ status: 404, ok: false }),
    );
    await TestBed.configureTestingModule({
      providers: [{ provide: DOCUMENT, useValue: { defaultView: null } }],
    }).compileComponents();
    const service = TestBed.inject(SiteProfileService);

    await service.bootstrap();
    expect(service.loadState()).toBe('not_found');
  });

  it('sets error when site-context returns 500', async () => {
    environment.siteProfile = 'school';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ status: 500, ok: false }),
    );
    await TestBed.configureTestingModule({
      providers: [{ provide: DOCUMENT, useValue: { defaultView: null } }],
    }).compileComponents();
    const service = TestBed.inject(SiteProfileService);

    await service.bootstrap();
    expect(service.loadState()).toBe('error');
  });

  it('sets ready with context on success', async () => {
    environment.siteProfile = 'school';
    const body = {
      subdomain: 'habib-jiroft',
      name: 'مدرسه حبیب',
      city: 'جیرفت',
      published: true,
      isDemo: false,
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        status: 200,
        ok: true,
        json: async () => body,
      }),
    );
    await TestBed.configureTestingModule({
      providers: [{ provide: DOCUMENT, useValue: { defaultView: null } }],
    }).compileComponents();
    const service = TestBed.inject(SiteProfileService);

    await service.bootstrap();
    expect(service.loadState()).toBe('ready');
    expect(service.context()?.name).toBe('مدرسه حبیب');
  });
});
