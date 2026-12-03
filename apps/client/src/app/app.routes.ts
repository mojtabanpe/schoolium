import { Route } from '@angular/router';
import { SchoolsComponent } from './pages/schools/schools.component';

export const appRoutes: Route[] = [
  { path: '', pathMatch: 'full', redirectTo: 'schools' },
  { path: 'schools', component: SchoolsComponent },
];
