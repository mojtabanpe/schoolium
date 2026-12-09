import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { defaultHomePath } from '../../shared/navigation';
import { AuthService } from '../services/auth';

export const authGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.ready;
  return auth.isLoggedIn() ? true : router.createUrlTree(['/login']);
};

export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.ready;
  return !auth.isLoggedIn()
    ? true
    : router.createUrlTree([defaultHomePath(auth.role())]);
};

export const homeRedirectGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.ready;
  return auth.isLoggedIn()
    ? router.createUrlTree([defaultHomePath(auth.role())])
    : router.createUrlTree(['/login']);
};
