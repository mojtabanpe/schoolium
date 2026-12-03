import { Route } from '@angular/router';
import { ClassesComponent } from './pages/classes/classes.component';

export const appRoutes: Route[] = [
  { path: '', pathMatch: 'full', redirectTo: 'classes' },
  { path: 'classes', component: ClassesComponent },
];
