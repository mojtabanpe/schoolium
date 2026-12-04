import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/** Blocks navigation to protected routes when there is no authenticated session. */
export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.isAuthenticated() ? true : router.createUrlTree(['/login']);
};

/** Keeps the read-only demo user out of admin-only areas (e.g. site requests). */
export const blockDemoGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.isDemo() ? router.createUrlTree(['/classes']) : true;
};

/** Platform-operator areas (site requests): SUPER_ADMIN only, mirroring the API. */
export const platformGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.user()?.role === 'SUPER_ADMIN'
    ? true
    : router.createUrlTree(['/classes']);
};
