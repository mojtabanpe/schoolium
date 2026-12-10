import { Route } from '@angular/router';
import type { RouteSeo } from './core/seo.service';
import { LandingComponent } from './pages/landing/landing.component';
import { LoginComponent } from './pages/login/login.component';
import { NotFoundComponent } from './pages/not-found/not-found.component';
import { BlogIndexComponent } from './content/blog-index.component';
import { ContentPageComponent } from './content/content-page.component';
import {
  contentPageResolver,
  contentSeoResolver,
} from './content/content.resolvers';
import { PrivacyComponent } from './pages/privacy/privacy.component';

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
    path: 'privacy',
    component: PrivacyComponent,
    data: {
      seo: {
        title: 'سیاست حریم خصوصی | اسکولیوم',
        description:
          'سیاست حریم خصوصی وب‌سایت، پنل مدیریت و اپلیکیشن اسکولیوم: چه اطلاعاتی جمع می‌شود و چگونه استفاده می‌شود.',
        canonicalPath: '/privacy',
      } satisfies RouteSeo,
    },
  },
  {
    path: 'blog',
    component: BlogIndexComponent,
    data: {
      seo: {
        title: 'وبلاگ اسکولیوم | مقاله‌هایی برای مدیران مدارس',
        description:
          'مقاله‌های کاربردی اسکولیوم دربارهٔ ساخت سایت مدرسه و مدیریت مدرسه.',
        canonicalPath: '/blog',
      } satisfies RouteSeo,
    },
  },
  {
    path: 'blog/:slug',
    component: ContentPageComponent,
    data: { kind: 'blog' },
    resolve: { page: contentPageResolver, seo: contentSeoResolver },
  },
  {
    path: 'lp/:slug',
    component: ContentPageComponent,
    data: { kind: 'lp' },
    resolve: { page: contentPageResolver, seo: contentSeoResolver },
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
