import {
  ChangeDetectionStrategy,
  Component,
  inject,
  type OnInit,
  signal,
} from '@angular/core';
import { GradesService } from '@schoolium/data-access';
import type { Grade } from '@schoolium/shared/types';
import {
  AppCard,
  AppTable,
  formatFaNumber,
  type TableColumn,
} from '@schoolium/ui';

interface Row {
  student: string;
  cls: string;
  score: string;
  weight: string;
}

@Component({
  selector: 'dash-grades',
  standalone: true,
  imports: [AppCard, AppTable],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mx-auto flex max-w-5xl flex-col gap-4 p-6">
      <h1 class="text-2xl font-bold">نمرات</h1>
      <app-card
        title="فهرست نمرات"
        description="نمرات به رقم فارسی نمایش داده می‌شوند"
      >
        @if (loading()) {
          <p class="text-muted-foreground">در حال بارگذاری…</p>
        } @else if (error()) {
          <p class="text-destructive">{{ error() }}</p>
        } @else if (rows().length === 0) {
          <p class="text-muted-foreground">موردی یافت نشد.</p>
        } @else {
          <app-table [columns]="columns" [rows]="rows()" />
        }
      </app-card>
    </section>
  `,
})
export class GradesComponent implements OnInit {
  private readonly service = inject(GradesService);

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly rows = signal<Row[]>([]);

  readonly columns: TableColumn<Row>[] = [
    { key: 'student', header: 'دانش‌آموز' },
    { key: 'cls', header: 'کلاس' },
    { key: 'score', header: 'نمره' },
    { key: 'weight', header: 'وزن' },
  ];

  ngOnInit(): void {
    this.service.list().subscribe({
      next: (data: Grade[]) => {
        this.rows.set(
          data.map((g) => ({
            student: g.studentId.slice(0, 8),
            cls: g.classId.slice(0, 8),
            score: formatFaNumber(g.score, { maximumFractionDigits: 2 }),
            weight: formatFaNumber(g.weight),
          })),
        );
        this.loading.set(false);
      },
      error: () => {
        this.error.set('امکان اتصال به سرور نیست.');
        this.loading.set(false);
      },
    });
  }
}
