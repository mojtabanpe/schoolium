import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { canOpenPath } from '../../shared/navigation';
import { AuthService } from '../services/auth';

/**
 * P9-3. A destination this account has no business on sends it back to the dashboard.
 *
 * Hiding a link from the sidebar was never access control: before this guard, a
 * student who typed `/admin` was handed the permission-management screen, and
 * `/site-articles` let them into the website's content. The API refuses their writes,
 * so nothing was corrupted — but the school asked why those tabs were there at all,
 * and "you can still reach it by URL" is the same bug one layer down.
 *
 * It runs on the layout route, so `state.url` is the child URL being navigated to and
 * one guard covers every screen inside. `shared/navigation.ts` decides; this only
 * asks.
 */
export const navGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.ready;
  if (!auth.isLoggedIn()) return router.createUrlTree(['/login']);
  const allowed = canOpenPath(
    auth.role(),
    (permission) => auth.hasPermission(permission),
    state.url,
  );
  // `/dashboard` is open to every signed-in role, so the redirect cannot loop.
  return allowed ? true : router.createUrlTree(['/dashboard']);
};
