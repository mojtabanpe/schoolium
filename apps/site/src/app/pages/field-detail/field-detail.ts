import { Component, signal, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { StudyField } from '@schoolium/models';
import { NavbarComponent } from '../../components/navbar/navbar';
import { FooterComponent } from '../../components/footer/footer';
import { database } from '../../core/database';
import { SeoService } from '../../core/seo.service';
import { SsrCache } from '../../core/ssr-cache';

@Component({
  selector: 'gam-field-detail',
  templateUrl: './field-detail.html',
  styleUrl: './field-detail.scss',
  imports: [RouterLink, NavbarComponent, FooterComponent],
})
export class FieldDetailPage {
  private route = inject(ActivatedRoute);
  private readonly seo = inject(SeoService);

  field = signal<StudyField | null>(null);
  siblings = signal<StudyField[]>([]);
  loading = signal(true);
  notFound = signal(false);

  private readonly cache = inject(SsrCache);

  categoryLabel(category: StudyField['category']): string {
    return category === 'vocational' ? 'هنرستان' : 'دبیرستان';
  }

  constructor() {
    const initialSlug = this.route.snapshot.paramMap.get('slug');
    if (initialSlug && !this.applyFromCache(initialSlug))
      void this.load(initialSlug);
    this.route.paramMap.subscribe((params) => {
      const slug = params.get('slug');
      if (slug && !this.applyFromCache(slug)) void this.load(slug);
    });
  }

  private itemKey(slug: string): string {
    return `study_fields.item.${slug}`;
  }

  private applyFromCache(slug: string): boolean {
    const cached = this.cache.peek<StudyField>(this.itemKey(slug));
    if (cached === undefined) return false;
    this.apply(cached);
    // the prerendered DOM already shows the siblings and no spinner: match it
    // synchronously, or hydration would replace the page with the loading state
    this.siblings.set(
      this.cache.peek<StudyField[]>(this.siblingsKey(cached.category, slug)) ??
        [],
    );
    this.notFound.set(false);
    this.loading.set(false);
    return true;
  }

  private siblingsKey(category: StudyField['category'], slug: string): string {
    return `study_fields.siblings.${category}.${slug}`;
  }

  private apply(field: StudyField): void {
    this.field.set(field);
    this.seo.setPage(field.title, field.description);
  }

  private async load(slug: string): Promise<void> {
    this.loading.set(true);
    this.notFound.set(false);
    try {
      const { data, error } = await this.cache.resolve(this.itemKey(slug), () =>
        database
          .from('study_fields')
          .select('*')
          .eq('slug', slug)
          .eq('is_active', true)
          .maybeSingle(),
      );

      if (error) throw error;
      if (!data) {
        this.notFound.set(true);
        this.seo.setContentNotFound('رشته یافت نشد');
        return;
      }

      const field = data as StudyField;
      this.apply(field);

      const { data: rest } = await this.cache.resolve(
        this.siblingsKey(field.category, slug),
        () =>
          database
            .from('study_fields')
            .select('*')
            .eq('is_active', true)
            .eq('category', field.category)
            .neq('slug', slug)
            .order('sort_order', { ascending: true }),
      );
      this.siblings.set((rest ?? []) as StudyField[]);
    } catch {
      this.notFound.set(true);
      this.seo.setContentNotFound('رشته یافت نشد');
    } finally {
      this.loading.set(false);
    }
  }
}
