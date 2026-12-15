import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { SiteProfileService } from '../core/site-profile.service';

/** Blocks demo-only sample pages on real school hosts. */
export const demoSampleGuard: CanActivateFn = () => {
  const profile = inject(SiteProfileService);
  if (profile.showsDemoSamplePages()) {
    return true;
  }
  return inject(Router).parseUrl('/');
};
