import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { provideApiUrl } from '@schoolium/data-access';
import { App } from './app';
import { ADTRACE_CONFIG } from './core/adtrace.service';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideApiUrl('/api'),
        {
          provide: ADTRACE_CONFIG,
          useValue: { appToken: '', environment: 'sandbox' },
        },
      ],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });
});
