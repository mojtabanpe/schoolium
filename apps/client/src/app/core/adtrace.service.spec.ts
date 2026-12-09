import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import {
  ADTRACE_CONFIG,
  ADTRACE_LOADER,
  ADTRACE_USER_AGENT,
  AdtraceService,
} from './adtrace.service';
import { isSchooliumNativeApp } from './webview-env';

describe('AdtraceService', () => {
  it('initializes web-adtrace exactly once in the browser with configured token and environment', async () => {
    const initSdk = vi.fn();
    const loader = vi.fn().mockResolvedValue({ default: { initSdk } });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: ADTRACE_CONFIG,
          useValue: { appToken: 'n7wkiisknd53', environment: 'production' },
        },
        { provide: ADTRACE_LOADER, useValue: loader },
      ],
    });

    const service = TestBed.inject(AdtraceService);
    const [first, second] = await Promise.all([service.init(), service.init()]);
    const third = await service.init();

    expect(first).toBe(true);
    expect(second).toBe(true);
    expect(third).toBe(true);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(initSdk).toHaveBeenCalledTimes(1);
    expect(initSdk).toHaveBeenCalledWith({
      appToken: 'n7wkiisknd53',
      environment: 'production',
    });
  });

  it('skips loading and initializing during SSR / prerender', async () => {
    const loader = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        {
          provide: ADTRACE_CONFIG,
          useValue: { appToken: 'n7wkiisknd53', environment: 'production' },
        },
        { provide: ADTRACE_LOADER, useValue: loader },
      ],
    });

    const service = TestBed.inject(AdtraceService);
    const initialized = await service.init();

    expect(initialized).toBe(false);
    expect(loader).not.toHaveBeenCalled();
  });

  it('disables the SDK cleanly with no import or error when appToken is empty', async () => {
    const loader = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: ADTRACE_CONFIG,
          useValue: { appToken: '   ', environment: 'sandbox' },
        },
        { provide: ADTRACE_LOADER, useValue: loader },
      ],
    });

    const service = TestBed.inject(AdtraceService);
    const initialized = await service.init();

    expect(initialized).toBe(false);
    expect(loader).not.toHaveBeenCalled();
  });

  it('swallows loader or init errors without crashing the app', async () => {
    const loader = vi.fn().mockRejectedValue(new Error('network blocked'));

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: ADTRACE_CONFIG,
          useValue: { appToken: 'n7wkiisknd53', environment: 'sandbox' },
        },
        { provide: ADTRACE_LOADER, useValue: loader },
      ],
    });

    const service = TestBed.inject(AdtraceService);
    await expect(service.init()).resolves.toBe(false);
  });

  it('skips web-adtrace inside the Schoolium native Android WebView to avoid double-counting', async () => {
    const loader = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: ADTRACE_CONFIG,
          useValue: { appToken: 'n7wkiisknd53', environment: 'production' },
        },
        { provide: ADTRACE_LOADER, useValue: loader },
        {
          provide: ADTRACE_USER_AGENT,
          useValue:
            'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile Safari/537.36 SchooliumApp/1.0.0',
        },
      ],
    });

    const service = TestBed.inject(AdtraceService);
    const initialized = await service.init();

    expect(initialized).toBe(false);
    expect(loader).not.toHaveBeenCalled();
    expect(isSchooliumNativeApp('Mozilla/5.0 SchooliumApp/1.0.0')).toBe(true);
    expect(isSchooliumNativeApp('Mozilla/5.0 Chrome/120.0')).toBe(false);
  });
});
