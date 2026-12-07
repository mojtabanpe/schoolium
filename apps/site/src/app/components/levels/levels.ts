import {
  Component,
  ElementRef,
  afterNextRender,
  inject,
  signal,
  computed,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatCount } from '@schoolium/numerals';
import type { StudyField, StudyFieldCategory } from '@schoolium/models';
import { database } from '../../core/database';
import { SsrCache } from '../../core/ssr-cache';

/** SsrCache key for the active study fields. */
const KEY = 'study_fields.list';

@Component({
  selector: 'gam-levels',
  templateUrl: './levels.html',
  styleUrl: './levels.scss',
  imports: [RouterLink],
})
export class LevelsComponent {
  private el = inject(ElementRef);
  private readonly cache = inject(SsrCache);

  activeTab = signal<StudyFieldCategory>('vocational');
  loading = signal(true);

  private allFields = signal<StudyField[]>([]);

  visibleFields = computed(() =>
    this.allFields().filter((f) => f.category === this.activeTab()),
  );

  skeletons = [1, 2, 3, 4, 5, 6];

  setTab(tab: StudyFieldCategory): void {
    this.activeTab.set(tab);
  }

  faIndex(n: number): string {
    const s = formatCount(n);
    return n < 10 ? `۰${s}` : s;
  }

  constructor() {
    if (!this.applyFromCache()) void this.loadFields();

    afterNextRender(() => {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('visible');
            }
          });
        },
        { threshold: 0.15 },
      );

      const elements = this.el.nativeElement.querySelectorAll(
        '.animate-on-scroll, .animate-zoom-in',
      );
      elements.forEach((el: Element) => observer.observe(el));
    });
  }

  private applyFromCache(): boolean {
    const cached = this.cache.peek<StudyField[]>(KEY);
    if (cached === undefined) return false;
    this.allFields.set(cached);
    this.loading.set(false);
    return true;
  }

  private async loadFields(): Promise<void> {
    const { data } = await this.cache.resolve(KEY, () =>
      database
        .from('study_fields')
        .select('*')
        .eq('is_active', true)
        .order('sort_order', { ascending: true }),
    );

    this.allFields.set((data ?? []) as StudyField[]);
    this.loading.set(false);
  }
}
