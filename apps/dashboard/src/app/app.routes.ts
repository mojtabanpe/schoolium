import { Route } from '@angular/router';
import {
  authGuard,
  guestGuard,
  homeRedirectGuard,
} from './core/guards/auth-guard';
import { navGuard } from './core/guards/nav-guard';

export const appRoutes: Route[] = [
  {
    path: '',
    pathMatch: 'full',
    canActivate: [homeRedirectGuard],
    children: [],
  },
  {
    path: 'login',
    loadComponent: () => import('./features/login/login').then((m) => m.Login),
    canActivate: [guestGuard],
  },
  {
    path: 'demo',
    loadComponent: () =>
      import('./features/demo/demo').then((m) => m.DemoEntry),
  },
  {
    path: '',
    loadComponent: () =>
      import('./shared/components/layout/layout').then((m) => m.Layout),
    // `navGuard` sees the child URL in `state.url`, so one entry guards every screen
    // below — a role that has no business on a path is sent back to the dashboard.
    canActivate: [authGuard, navGuard],
    children: [
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/dashboard/dashboard').then((m) => m.Dashboard),
      },
      {
        path: 'profile',
        loadComponent: () =>
          import('./features/profile/profile').then((m) => m.ProfilePage),
      },
      {
        path: 'install',
        loadComponent: () =>
          import('./features/install/install').then((m) => m.Install),
      },
      {
        path: 'students',
        loadComponent: () =>
          import('./features/students/students').then((m) => m.Students),
      },
      {
        // P11-1. Parent accounts and the spreadsheet import that makes them.
        path: 'parents',
        loadComponent: () =>
          import('./features/parents/parents').then((m) => m.Parents),
      },
      {
        path: 'teachers',
        loadComponent: () =>
          import('./features/teachers/teachers').then((m) => m.Teachers),
      },
      {
        // P12-6. The deputies and the office, defined like every other role.
        path: 'staff',
        loadComponent: () =>
          import('./features/staff/staff').then((m) => m.Staff),
      },
      {
        path: 'classes',
        loadComponent: () =>
          import('./features/classes/classes').then((m) => m.Classes),
      },
      {
        // P9-2. Subjects were referenced by grades, exams and the timetable but could
        // never be created from the panel.
        path: 'subjects',
        loadComponent: () =>
          import('./features/subjects/subjects').then((m) => m.Subjects),
      },
      {
        path: 'grades',
        loadComponent: () =>
          import('./features/grades/grades').then((m) => m.Grades),
      },
      {
        path: 'attendance',
        loadComponent: () =>
          import('./features/attendance/attendance').then(
            (m) => m.AttendancePage,
          ),
      },
      {
        path: 'assignments',
        loadComponent: () =>
          import('./features/assignments/assignments').then(
            (m) => m.Assignments,
          ),
      },
      {
        path: 'suggestions',
        loadComponent: () =>
          import('./features/suggestions/suggestions').then(
            (m) => m.Suggestions,
          ),
      },
      {
        path: 'student-file',
        loadComponent: () =>
          import('./features/student-file/student-file').then(
            (m) => m.StudentFile,
          ),
      },
      {
        path: 'finance',
        loadComponent: () =>
          import('./features/finance/finance').then((m) => m.Finance),
      },
      {
        // P7-8: issuing tuition is its own destination, not a card inside the
        // plan-definition screen — plans are configured once, this runs all day.
        path: 'tuition-issuance',
        loadComponent: () =>
          import('./features/tuition-issuance/tuition-issuance').then(
            (m) => m.TuitionIssuance,
          ),
      },
      {
        path: 'welfare',
        loadComponent: () =>
          import('./features/welfare/welfare').then((m) => m.Welfare),
      },
      {
        path: 'counseling',
        loadComponent: () =>
          import('./features/counseling/counseling').then((m) => m.Counseling),
      },
      {
        path: 'behavior',
        loadComponent: () =>
          import('./features/behavior/behavior').then((m) => m.Behavior),
      },
      {
        path: 'academics',
        loadComponent: () =>
          import('./features/academics/academics').then((m) => m.Academics),
      },
      {
        path: 'exams',
        loadComponent: () =>
          import('./features/exams/exams').then((m) => m.Exams),
      },
      {
        path: 'materials',
        loadComponent: () =>
          import('./features/materials/materials').then((m) => m.Materials),
      },
      {
        path: 'announcements',
        loadComponent: () =>
          import('./features/announcements/announcements').then(
            (m) => m.Announcements,
          ),
      },
      {
        path: 'meetings',
        loadComponent: () =>
          import('./features/meetings/meetings').then((m) => m.Meetings),
      },
      {
        path: 'recordings',
        loadComponent: () =>
          import('./features/recordings/recordings').then((m) => m.Recordings),
      },
      {
        path: 'messages',
        loadComponent: () =>
          import('./features/messages/messages').then((m) => m.Messages),
      },
      {
        path: 'reports',
        loadComponent: () =>
          import('./features/reports/reports').then((m) => m.Reports),
      },
      {
        path: 'site-articles',
        loadComponent: () =>
          import('./features/site-articles/site-articles').then(
            (m) => m.SiteArticles,
          ),
      },
      {
        path: 'facilities',
        loadComponent: () =>
          import('./features/facilities/facilities').then((m) => m.Facilities),
      },
      {
        path: 'study-fields',
        loadComponent: () =>
          import('./features/study-fields/study-fields').then(
            (m) => m.StudyFields,
          ),
      },
      {
        path: 'preregistrations',
        loadComponent: () =>
          import('./features/preregistrations/preregistrations').then(
            (m) => m.Preregistrations,
          ),
      },
      {
        path: 'teacher-applications',
        loadComponent: () =>
          import('./features/teacher-applications/teacher-applications').then(
            (m) => m.TeacherApplications,
          ),
      },
      {
        path: 'site-occasions',
        loadComponent: () =>
          import('./features/site-occasions/site-occasions').then(
            (m) => m.SiteOccasions,
          ),
      },
      {
        path: 'site-honors',
        loadComponent: () =>
          import('./features/site-honors/site-honors').then(
            (m) => m.SiteHonors,
          ),
      },
      {
        path: 'site-staff',
        loadComponent: () =>
          import('./features/site-staff/site-staff').then((m) => m.SiteStaff),
      },
      {
        path: 'site-slides',
        loadComponent: () =>
          import('./features/site-slides/site-slides').then(
            (m) => m.SiteSlides,
          ),
      },
      {
        path: 'site-promos',
        loadComponent: () =>
          import('./features/site-promos/site-promos').then(
            (m) => m.SitePromos,
          ),
      },
      {
        path: 'site',
        pathMatch: 'full',
        redirectTo: 'site-settings',
      },
      {
        path: 'site-settings',
        loadComponent: () =>
          import('./features/site-settings/site-settings').then(
            (m) => m.SiteSettings,
          ),
      },
      {
        path: 'platform',
        loadComponent: () =>
          import('./features/platform/platform').then(
            (m) => m.PlatformOverviewPage,
          ),
      },
      {
        path: 'requests',
        loadComponent: () =>
          import('./features/requests/requests').then((m) => m.Requests),
      },
      {
        path: 'billing',
        loadComponent: () =>
          import('./features/billing/billing').then((m) => m.Billing),
      },
      {
        path: 'admin',
        loadComponent: () =>
          import('./features/admin/admin').then((m) => m.Admin),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
