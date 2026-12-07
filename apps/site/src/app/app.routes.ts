import { Route } from '@angular/router';
import { HomeComponent } from './home/home';

export const appRoutes: Route[] = [
  { path: '', component: HomeComponent },
  {
    path: 'news', data: { title: 'اخبار و اطلاعیه‌ها', description: 'آخرین اخبار، اطلاعیه‌ها و رویدادهای مدرسه نمونه اسکولیوم.' },
    loadComponent: () =>
      import('./pages/news-list/news-list').then((m) => m.NewsListPage),
  },
  {
    path: 'news/:id', data: { seoFromPage: true },
    loadComponent: () =>
      import('./pages/news-detail/news-detail').then((m) => m.NewsDetailPage),
  },
  {
    path: 'fields/:slug', data: { seoFromPage: true },
    loadComponent: () =>
      import('./pages/field-detail/field-detail').then((m) => m.FieldDetailPage),
  },
  {
    path: 'rules', data: { title: 'قوانین و مقررات', description: 'قوانین و مقررات آموزشی و انضباطی مدرسه نمونه اسکولیوم.' },
    loadComponent: () =>
      import('./pages/rules/rules').then((m) => m.RulesPage),
  },
  {
    path: 'preregister', data: { title: 'پیش‌ثبت‌نام', description: 'پیش‌ثبت‌نام آنلاین در مدرسه نمونه اسکولیوم برای سال تحصیلی جدید.' },
    loadComponent: () =>
      import('./pages/preregister/preregister').then((m) => m.PreregisterPage),
  },
  {
    path: 'join-us', data: { title: 'همکاری با ما', description: 'فرصت‌های همکاری و استخدام در مدرسه نمونه اسکولیوم.' },
    loadComponent: () =>
      import('./pages/join-us/join-us').then((m) => m.JoinUsPage),
  },
  {
    path: 'faq', data: { title: 'سؤالات متداول', description: 'پاسخ پرسش‌های رایج درباره ثبت‌نام، رشته‌ها و کلاس‌های مدرسه نمونه اسکولیوم.' },
    loadComponent: () => import('./pages/faq/faq').then((m) => m.FaqPage),
  },
  {
    path: 'facilities/:slug', data: { seoFromPage: true },
    loadComponent: () =>
      import('./pages/facility-detail/facility-detail').then(
        (m) => m.FacilityDetailPage
      ),
  },
  { path: '**', redirectTo: '' },
];
