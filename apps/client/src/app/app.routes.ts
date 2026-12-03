import { Route } from '@angular/router';
import { LoginComponent } from './pages/login/login.component';
import { SchoolsComponent } from './pages/schools/schools.component';

export const appRoutes: Route[] = [
  { path: '', pathMatch: 'full', redirectTo: 'schools' },
  { path: 'schools', component: SchoolsComponent },
  { path: 'login', component: LoginComponent },
];
