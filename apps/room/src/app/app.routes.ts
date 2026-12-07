import { Route } from '@angular/router';

export const appRoutes: Route[] = [
  {
    path: '',
    loadComponent: () => import('./features/home/home').then(m => m.Home),
  },
  {
    // the invite link the dashboard hands out
    path: 'm/:slug',
    loadComponent: () =>
      import('./features/meeting/meeting').then(m => m.Meeting),
  },
  {
    path: 'archive',
    loadComponent: () =>
      import('./features/archive/archive').then(m => m.Archive),
  },
  { path: '**', redirectTo: '' },
];
