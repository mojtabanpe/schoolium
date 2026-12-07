import { Route } from '@angular/router';
import { AboutPage } from './pages/about/about.page';
import { ContactPage } from './pages/contact/contact.page';
import { HomePage } from './pages/home/home.page';
import { NewsDetailPage } from './pages/news-detail/news-detail.page';
import { NewsPage } from './pages/news/news.page';

export const appRoutes: Route[] = [
  { path: '', component: HomePage },
  { path: 'about', component: AboutPage },
  { path: 'news', component: NewsPage },
  { path: 'news/:id', component: NewsDetailPage },
  { path: 'contact', component: ContactPage },
  { path: '**', redirectTo: '' },
];
