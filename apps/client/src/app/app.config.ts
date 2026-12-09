import {
  ApplicationConfig,
  isDevMode,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection,
} from '@angular/core';
import {
  provideHttpClient,
  withFetch,
  withInterceptors,
} from '@angular/common/http';
import { provideClientHydration } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { authInterceptor, provideApiUrl } from '@schoolium/data-access';
import { provideFaLocale } from '@schoolium/ui';
import { environment } from '../environments/environment';
import { appRoutes } from './app.routes';
import { isSchooliumNativeApp } from './core/webview-env';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    provideRouter(appRoutes),
    provideClientHydration(),
    provideHttpClient(withFetch(), withInterceptors([authInterceptor])),
    provideFaLocale(),
    provideApiUrl(environment.apiUrl),
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode() && !isSchooliumNativeApp(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
