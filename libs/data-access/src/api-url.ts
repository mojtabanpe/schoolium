import { InjectionToken, type Provider } from '@angular/core';

/** Base URL of the NestJS API, provided per application from its environment. */
export const API_URL = new InjectionToken<string>('API_URL');

/** Wire the environment-configured API base URL into the data-access layer. */
export function provideApiUrl(url: string): Provider {
  return { provide: API_URL, useValue: url };
}
