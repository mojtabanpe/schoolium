import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { demoSampleGuard } from './demo-sample.guard';
import { SiteProfileService } from '../core/site-profile.service';

describe('demoSampleGuard', () => {
  it('allows demo profile', () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: SiteProfileService,
          useValue: { showsDemoSamplePages: () => true },
        },
      ],
    });
    const result = TestBed.runInInjectionContext(() =>
      demoSampleGuard({} as never, {} as never),
    );
    expect(result).toBe(true);
  });

  it('redirects real school profile to home', () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: SiteProfileService,
          useValue: { showsDemoSamplePages: () => false },
        },
      ],
    });
    const result = TestBed.runInInjectionContext(() =>
      demoSampleGuard({} as never, {} as never),
    );
    expect(result).toEqual(TestBed.inject(Router).parseUrl('/'));
  });
});
