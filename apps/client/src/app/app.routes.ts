import { Route } from '@angular/router';
import type { RouteSeo } from './core/seo.service';
import { LandingComponent } from './pages/landing/landing.component';
import { LoginComponent } from './pages/login/login.component';
import { NotFoundComponent } from './pages/not-found/not-found.component';
import { SchoolsComponent } from './pages/schools/schools.component';

const NOT_FOUND_SEO: RouteSeo = {
  title: 'صفحه پیدا نشد | اسکولیوم',
  description: 'نشانی واردشده در اسکولیوم پیدا نشد.',
  noindex: true,
};

export const appRoutes: Route[] = [
  {
    path: '',
    component: LandingComponent,
    data: {
      seo: {
        title: 'اسکولیوم — پلتفرم وب‌سایت و مدیریت مدارس',
        description:
          'اسکولیوم — وب‌سایت اختصاصی و پنل مدیریت مدرسه، فارسی و راست‌به‌چپ؛ تحویل سایت و پنل در ۳ روز.',
        canonicalPath: '/',
        landingSchema: true,
      } satisfies RouteSeo,
    },
  },
  {
    path: 'schools',
    component: SchoolsComponent,
    data: {
      seo: {
        title: 'فهرست مدارس | اسکولیوم',
        description: 'فهرست مدارس ثبت‌شده در پلتفرم اسکولیوم.',
        // Sample data only and empty in the prerendered HTML: keep out of search.
        noindex: true,
      } satisfies RouteSeo,
    },
  },
  {
    path: 'login',
    component: LoginComponent,
    data: {
      seo: {
        title: 'ورود | اسکولیوم',
        description: 'ورود به حساب کاربری در اسکولیوم.',
        noindex: true,
      } satisfies RouteSeo,
    },
  },
  {
    path: '404',
    component: NotFoundComponent,
    data: { seo: NOT_FOUND_SEO },
  },
  {
    path: '**',
    component: NotFoundComponent,
    data: { seo: NOT_FOUND_SEO },
  },
];
