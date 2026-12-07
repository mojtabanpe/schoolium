import { Component, signal, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DOCUMENT } from '@angular/common';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import type { Facility } from '@schoolium/models';
import { NavbarComponent } from '../../components/navbar/navbar';
import { FooterComponent } from '../../components/footer/footer';
import { database } from '../../core/database';
import { SeoService } from '../../core/seo.service';
import { SsrCache } from '../../core/ssr-cache';
import { sanitizeRichHtml } from '../../core/sanitize-rich-html';

@Component({
  selector: 'gam-facility-detail',
  templateUrl: './facility-detail.html',
  styleUrl: './facility-detail.scss',
  imports: [RouterLink, NavbarComponent, FooterComponent],
})
export class FacilityDetailPage {
  private route = inject(ActivatedRoute);
  private readonly seo = inject(SeoService);
  private sanitizer = inject(DomSanitizer);
  private readonly document = inject(DOCUMENT);

  facility = signal<Facility | null>(null);
  children = signal<Facility[]>([]);
  /** root-first chain of ancestors, for the breadcrumb */
  ancestors = signal<Facility[]>([]);
  content = signal<SafeHtml | null>(null);
  loading = signal(true);
  notFound = signal(false);

  private readonly cache = inject(SsrCache);

  constructor() {
    const initialSlug = this.route.snapshot.paramMap.get('slug');
    if (initialSlug && !this.applyFromCache(initialSlug)) void this.load(initialSlug);
    this.route.paramMap.subscribe((params) => {
      const slug = params.get('slug');
      if (slug && !this.applyFromCache(slug)) void this.load(slug);
    });
  }

  private itemKey(slug: string): string {
    return `facilities.item.${slug}`;
  }

  private applyFromCache(slug: string): boolean {
    const cached = this.cache.peek<Facility>(this.itemKey(slug));
    if (cached === undefined) return false;
    this.apply(cached);
    // match the prerendered DOM synchronously (children, breadcrumb, no spinner),
    // or hydration would replace the page with the loading state
    this.children.set(this.cache.peek<Facility[]>(`facilities.children.${cached.slug}`) ?? []);
    const chain: Facility[] = [];
    let parentId = cached.parent_id;
    while (parentId && chain.length < 10) {
      const parent = this.cache.peek<Facility>(`facilities.parent.${parentId}`);
      if (!parent) break;
      chain.unshift(parent);
      parentId = parent.parent_id;
    }
    this.ancestors.set(chain);
    this.notFound.set(false);
    this.loading.set(false);
    return true;
  }

  private apply(facility: Facility): void {
    this.facility.set(facility);
    this.seo.setPage(facility.title, facility.summary || facility.title);

    // admin-authored HTML: allow-list it, then hand it to Angular as trusted so
    // <video> survives the default sanitizer
    this.content.set(
      facility.content
        ? this.sanitizer.bypassSecurityTrustHtml(
            sanitizeRichHtml(facility.content, this.document),
          )
        : null
    );
  }

  private async load(slug: string): Promise<void> {
    this.loading.set(true);
    this.notFound.set(false);
    this.content.set(null);

    try {
      const { data, error } = await this.cache.resolve(this.itemKey(slug), () =>
        database
          .from('facilities')
          .select('*')
          .eq('slug', slug)
          .eq('is_active', true)
          .maybeSingle(),
      );

      if (error) throw error;
      if (!data) {
        this.notFound.set(true);
        return;
      }

      const facility = data as Facility;
      this.apply(facility);

      await Promise.all([this.loadChildren(facility), this.loadAncestors(facility)]);
    } catch {
      this.notFound.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  private async loadChildren(facility: Facility): Promise<void> {
    const { data } = await this.cache.resolve(`facilities.children.${facility.slug}`, () =>
      database
        .from('facilities')
        .select('*')
        .eq('is_active', true)
        .eq('parent_id', facility.id)
        .order('sort_order', { ascending: true }),
    );
    this.children.set((data ?? []) as Facility[]);
  }

  private async loadAncestors(facility: Facility): Promise<void> {
    const chain: Facility[] = [];
    let parentId = facility.parent_id;

    // depth is small (a handful of levels), so walking up one query at a time is fine
    while (parentId && chain.length < 10) {
      const { data } = await this.cache.resolve(`facilities.parent.${parentId}`, () =>
        database
          .from('facilities')
          .select('*')
          .eq('id', parentId)
          .maybeSingle(),
      );
      if (!data) break;
      const parent = data as Facility;
      chain.unshift(parent);
      parentId = parent.parent_id;
    }

    this.ancestors.set(chain);
  }
}
