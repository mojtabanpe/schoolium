import {
  ChangeDetectionStrategy,
  Component,
  inject,
  type OnInit,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { PublicSiteService } from '@schoolium/data-access';
import type { PublicNews } from '@schoolium/shared/types';
import { faDate } from '../../core/format';
import { SiteStore } from '../../core/site.store';

@Component({
  selector: 'app-news-detail-page',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-10">
      <a routerLink="/news" class="text-sm text-primary hover:underline"
        >← همهٔ اخبار</a
      >
      @if (loading()) {
        <p class="text-muted-foreground">در حال بارگذاری…</p>
      } @else if (item(); as n) {
        <h1 class="text-2xl font-bold">{{ n.title }}</h1>
        <span class="text-xs text-muted-foreground">{{
          date(n.createdAt)
        }}</span>
        <p class="whitespace-pre-line leading-8">{{ n.body }}</p>
      } @else {
        <p class="text-muted-foreground">این خبر پیدا نشد.</p>
      }
    </article>
  `,
})
export class NewsDetailPage implements OnInit {
  private readonly store = inject(SiteStore);
  private readonly api = inject(PublicSiteService);
  private readonly route = inject(ActivatedRoute);

  protected readonly loading = signal(true);
  protected readonly item = signal<PublicNews | null>(null);
  protected readonly date = faDate;

  ngOnInit(): void {
    const sub = this.store.subdomain();
    const id = this.route.snapshot.paramMap.get('id');
    if (!sub || !id) {
      this.loading.set(false);
      return;
    }
    this.api.newsItem(sub, id).subscribe({
      next: (n) => {
        this.item.set(n);
        this.store.setTitle(n.title);
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }
}
