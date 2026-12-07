import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  type OnInit,
  signal,
} from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AppIcon } from '@schoolium/ui';
import { brandVars } from './core/brand';
import { SiteStore } from './core/site.store';

@Component({
  imports: [RouterOutlet, RouterLink, RouterLinkActive, AppIcon],
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App implements OnInit {
  protected readonly store = inject(SiteStore);
  protected readonly menuOpen = signal(false);
  protected readonly year = new Intl.DateTimeFormat('fa-IR', {
    year: 'numeric',
  }).format(new Date());

  protected readonly vars = computed(() =>
    brandVars(this.store.site()?.brandColor ?? ''),
  );

  protected readonly links = [
    { path: '/', label: 'خانه', exact: true },
    { path: '/about', label: 'معرفی', exact: false },
    { path: '/news', label: 'اخبار', exact: false },
    { path: '/contact', label: 'تماس', exact: false },
  ];

  ngOnInit(): void {
    this.store.load();
  }
}
