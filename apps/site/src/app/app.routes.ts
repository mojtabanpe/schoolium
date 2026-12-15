import { Route } from '@angular/router';
import { demoSampleGuard } from './guards/demo-sample.guard';
import { HomeComponent } from './home/home';

export const appRoutes: Route[] = [
  { path: '', component: HomeComponent },
  {
    path: 'news',
    data: {
      title: 'اخبار و اطلاعیه‌ها',
      description: 'آخرین اخبار و اطلاعیه‌های مدرسه.',
    },
    loadComponent: () =>
      import('./pages/news-list/news-list').then((m) => m.NewsListPage),
  },
  {
    path: 'news/:id',
    data: { seoFromPage: true },
    loadComponent: () =>
      import('./pages/news-detail/news-detail').then((m) => m.NewsDetailPage),
  },
  {
    path: 'fields/:slug',
    data: { seoFromPage: true },
    loadComponent: () =>
      import('./pages/field-detail/field-detail').then(
        (m) => m.FieldDetailPage,
      ),
  },
  {
    path: 'rules',
    canActivate: [demoSampleGuard],
    data: {
      title: 'قوانین و مقررات',
      description: 'قوانین و مقررات آموزشی و انضباطی مدرسه.',
    },
    loadComponent: () => import('./pages/rules/rules').then((m) => m.RulesPage),
  },
  {
    path: 'preregister',
    data: {
      title: 'پیش‌ثبت‌نام',
      description: 'پیش‌ثبت‌نام آنلاین برای سال تحصیلی جدید.',
    },
    loadComponent: () =>
      import('./pages/preregister/preregister').then((m) => m.PreregisterPage),
  },
  {
    path: 'join-us',
    data: {
      title: 'همکاری با ما',
      description: 'فرصت‌های همکاری و استخدام در مدرسه.',
    },
    loadComponent: () =>
      import('./pages/join-us/join-us').then((m) => m.JoinUsPage),
  },
  {
    path: 'faq',
    canActivate: [demoSampleGuard],
    data: {
      title: 'سؤالات متداول',
      description: 'پاسخ پرسش‌های رایج درباره ثبت‌نام و پذیرش.',
    },
    loadComponent: () => import('./pages/faq/faq').then((m) => m.FaqPage),
  },
  {
    path: 'facilities/:slug',
    data: { seoFromPage: true },
    loadComponent: () =>
      import('./pages/facility-detail/facility-detail').then(
        (m) => m.FacilityDetailPage,
      ),
  },
  { path: '**', redirectTo: '' },
];
