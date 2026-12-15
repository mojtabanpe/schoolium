import { Component, signal, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DOCUMENT } from '@angular/common';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { NavbarComponent } from '../../components/navbar/navbar';
import { FooterComponent } from '../../components/footer/footer';
import { database } from '../../core/database';
import { SeoService } from '../../core/seo.service';
import { SsrCache } from '../../core/ssr-cache';
import { sanitizeRichHtml } from '../../core/sanitize-rich-html';

interface Announcement {
  id: string;
  title: string;
  body: string;
  content_html: string | null;
  image_url: string | null;
  created_at: string;
}

const jalaliDate = new Intl.DateTimeFormat('fa-IR', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

@Component({
  selector: 'gam-news-detail',
  templateUrl: './news-detail.html',
  styleUrl: './news-detail.scss',
  imports: [RouterLink, NavbarComponent, FooterComponent],
})
export class NewsDetailPage {
  private route = inject(ActivatedRoute);
  private readonly seo = inject(SeoService);
  private sanitizer = inject(DomSanitizer);

  item = signal<Announcement | null>(null);
  content = signal<SafeHtml | null>(null);
  others = signal<Announcement[]>([]);
  loading = signal(true);
  notFound = signal(false);

  private readonly cache = inject(SsrCache);
  private readonly document = inject(DOCUMENT);

  constructor() {
    // apply the prerendered item synchronously (hydration-safe first render),
    // then follow route-param changes as before
    const initialId = this.route.snapshot.paramMap.get('id');
    if (initialId && !this.applyFromCache(initialId)) void this.load(initialId);
    this.route.paramMap.subscribe((params) => {
      const id = params.get('id');
      if (id && !this.applyFromCache(id)) void this.load(id);
    });
  }

  private itemKey(id: string): string {
    return `announcements.item.${id}`;
  }

  private applyFromCache(id: string): boolean {
    const cached = this.cache.peek<Announcement>(this.itemKey(id));
    if (cached === undefined) return false;
    this.apply(cached);
    return true;
  }

  private apply(announcement: Announcement): void {
    this.item.set(announcement);
    this.seo.setPage(
      announcement.title,
      announcement.body,
      announcement.image_url,
    );
    this.content.set(
      announcement.content_html
        ? this.sanitizer.bypassSecurityTrustHtml(
            sanitizeRichHtml(announcement.content_html, this.document),
          )
        : null,
    );
    this.loading.set(false);
  }

  faDate(iso: string): string {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : jalaliDate.format(d);
  }

  private async load(id: string): Promise<void> {
    this.loading.set(true);
    this.notFound.set(false);
    this.content.set(null);
    try {
      const { data, error } = await this.cache.resolve(this.itemKey(id), () =>
        database
          .from('announcements')
          .select('id, title, body, content_html, image_url, created_at')
          .eq('id', id)
          .eq('is_published', true)
          .maybeSingle(),
      );

      if (error) throw error;
      if (!data) {
        this.notFound.set(true);
        this.seo.setContentNotFound('خبر یافت نشد');
      } else {
        this.apply(data as Announcement);
        const { data: rest } = await this.cache.resolve(
          `announcements.others.${id}`,
          () =>
            database
              .from('announcements')
              .select('id, title, body, content_html, image_url, created_at')
              .eq('is_published', true)
              .neq('id', id)
              .order('created_at', { ascending: false })
              .limit(3),
        );
        this.others.set(rest ?? []);
      }
    } catch {
      this.notFound.set(true);
      this.seo.setContentNotFound('خبر یافت نشد');
    } finally {
      this.loading.set(false);
    }
  }
}
