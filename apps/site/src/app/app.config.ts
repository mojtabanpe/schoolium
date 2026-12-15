import {
  APP_INITIALIZER,
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideClientHydration } from '@angular/platform-browser';
import { provideRouter, withInMemoryScrolling } from '@angular/router';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { appRoutes } from './app.routes';
import { SiteProfileService } from './core/site-profile.service';
import { SiteSectionsCatalogService } from './core/site-sections-catalog.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideClientHydration(),
    provideRouter(
      appRoutes,
      withInMemoryScrolling({ scrollPositionRestoration: 'top' }),
    ),
    provideAnimationsAsync(),
    {
      provide: APP_INITIALIZER,
      useFactory:
        (profile: SiteProfileService, catalog: SiteSectionsCatalogService) =>
        async () => {
          await profile.bootstrap();
          if (profile.loadState() === 'ready') {
            await catalog.refresh();
          }
        },
      deps: [SiteProfileService, SiteSectionsCatalogService],
      multi: true,
    },
  ],
};
