import { Route } from '@angular/router';
import {
  authGuard,
  blockDemoGuard,
  platformGuard,
} from '@schoolium/data-access';
import { ClassesComponent } from './pages/classes/classes.component';
import { DemoComponent } from './pages/demo/demo.component';
import { GradesComponent } from './pages/grades/grades.component';
import { LoginComponent } from './pages/login/login.component';
import { RequestsComponent } from './pages/requests/requests.component';
import { StudentsComponent } from './pages/students/students.component';
import { TeachersComponent } from './pages/teachers/teachers.component';
import { SiteComponent } from './pages/site/site.component';
import { ShellComponent } from './shell/shell.component';

export const appRoutes: Route[] = [
  { path: 'login', component: LoginComponent },
  { path: 'demo', component: DemoComponent },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'classes' },
      { path: 'classes', component: ClassesComponent },
      { path: 'students', component: StudentsComponent },
      { path: 'teachers', component: TeachersComponent },
      { path: 'grades', component: GradesComponent },
      { path: 'site', component: SiteComponent },
      {
        path: 'requests',
        component: RequestsComponent,
        canActivate: [blockDemoGuard, platformGuard],
      },
    ],
  },
];
