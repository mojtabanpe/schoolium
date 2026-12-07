import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmInput } from '@schoolium/input';
import { HlmButton } from '@schoolium/button';
import { HlmLabel } from '@schoolium/label';
import type { StudyField, StudyFieldCategory } from '@schoolium/models';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import { GamNumberInput } from '@schoolium/numerals-ui';
import { PersianCountPipe } from '@schoolium/numerals-ui';

const CATEGORY_LABELS: Record<StudyFieldCategory, string> = {
  vocational: 'هنرستان',
  high: 'دبیرستان',
};

@Component({
  selector: 'gam-study-fields',
  imports: [FormsModule, HlmInput, HlmButton, HlmLabel, SkeletonRows, GamNumberInput, PersianCountPipe],
  templateUrl: './study-fields.html',
})
export class StudyFields implements OnInit {
  private readonly database = inject(DatabaseService);

  protected readonly categoryLabels = CATEGORY_LABELS;
  protected readonly loading = signal(true);
  protected readonly items = signal<StudyField[]>([]);
  protected readonly showModal = signal(false);
  protected readonly saving = signal(false);
  protected readonly modalError = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  protected readonly deleting = signal<StudyField | null>(null);
  protected readonly activeCategory = signal<StudyFieldCategory>('vocational');

  protected readonly visible = computed(() =>
    this.items().filter((f) => f.category === this.activeCategory())
  );

  protected mForm = {
    title: '',
    slug: '',
    category: 'vocational' as StudyFieldCategory,
    image_url: '',
    description: '',
    sort_order: 0,
  };

  async ngOnInit() {
    await this.load();
  }

  protected setCategory(category: StudyFieldCategory) {
    this.activeCategory.set(category);
  }

  private async load() {
    this.loading.set(true);
    const { data } = await this.database.client
      .from('study_fields')
      .select('*')
      .order('category', { ascending: true })
      .order('sort_order', { ascending: true });
    this.items.set((data ?? []) as StudyField[]);
    this.loading.set(false);
  }

  protected async toggleActive(f: StudyField) {
    await this.database.client
      .from('study_fields')
      .update({ is_active: !f.is_active, updated_at: new Date().toISOString() })
      .eq('id', f.id);
    await this.load();
  }

  protected openModal() {
    this.editingId.set(null);
    this.mForm = {
      title: '',
      slug: '',
      category: this.activeCategory(),
      image_url: '',
      description: '',
      sort_order: this.visible().length + 1,
    };
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected editField(f: StudyField) {
    this.editingId.set(f.id);
    this.mForm = {
      title: f.title,
      slug: f.slug,
      category: f.category,
      image_url: f.image_url ?? '',
      description: f.description,
      sort_order: f.sort_order,
    };
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected closeModal() {
    this.showModal.set(false);
  }

  protected confirmDelete(f: StudyField) {
    this.deleting.set(f);
  }

  protected async doDelete() {
    const f = this.deleting();
    if (!f) return;
    this.saving.set(true);
    await this.database.client.from('study_fields').delete().eq('id', f.id);
    this.saving.set(false);
    this.deleting.set(null);
    await this.load();
  }

  protected async save() {
    this.saving.set(true);
    this.modalError.set(null);
    try {
      const slug = this.mForm.slug.trim();
      if (!this.mForm.title.trim() || !this.mForm.description.trim()) {
        throw new Error('عنوان و متن رشته الزامی است');
      }
      if (!/^[a-z0-9-]+$/.test(slug)) {
        throw new Error('شناسه فقط می‌تواند شامل حروف انگلیسی کوچک، عدد و خط تیره باشد');
      }

      const row = {
        title: this.mForm.title.trim(),
        slug,
        category: this.mForm.category,
        image_url: this.mForm.image_url.trim() || null,
        description: this.mForm.description.trim(),
        sort_order: Number(this.mForm.sort_order) || 0,
        updated_at: new Date().toISOString(),
      };

      const id = this.editingId();
      const { error } = id
        ? await this.database.client.from('study_fields').update(row).eq('id', id)
        : await this.database.client.from('study_fields').insert({ ...row, is_active: true });

      if (error) {
        throw new Error(
          error.code === '23505' ? 'این شناسه قبلاً استفاده شده است' : 'ذخیره‌سازی ناموفق بود'
        );
      }

      this.showModal.set(false);
      await this.load();
    } catch (e: unknown) {
      this.modalError.set(e instanceof Error ? e.message : 'خطا');
    } finally {
      this.saving.set(false);
    }
  }
}
