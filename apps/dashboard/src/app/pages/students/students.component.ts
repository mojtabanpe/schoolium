import {
  ChangeDetectionStrategy,
  Component,
  inject,
  type OnInit,
  signal,
} from '@angular/core';
import { StudentsService } from '@schoolium/data-access';
import type { Student } from '@schoolium/shared/types';
import { AppCard, AppTable, type TableColumn } from '@schoolium/ui';

interface Row {
  name: string;
  gradeLevel: string;
}

@Component({
  selector: 'dash-students',
  standalone: true,
  imports: [AppCard, AppTable],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mx-auto flex max-w-5xl flex-col gap-4 p-6">
      <h1 class="text-2xl font-bold">دانش‌آموزان</h1>
      <app-card title="فهرست دانش‌آموزان" description="نام و پایه‌ی تحصیلی">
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
export class StudentsComponent implements OnInit {
  private readonly service = inject(StudentsService);

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly rows = signal<Row[]>([]);

  readonly columns: TableColumn<Row>[] = [
    { key: 'name', header: 'نام' },
    { key: 'gradeLevel', header: 'پایه' },
  ];

  ngOnInit(): void {
    this.service.list().subscribe({
      next: (data: Student[]) => {
        this.rows.set(
          data.map((s) => ({
            name: s.fullName,
            gradeLevel: s.gradeLevel ?? '—',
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
