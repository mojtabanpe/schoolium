import {
  ChangeDetectionStrategy,
  Component,
  inject,
  type OnInit,
  signal,
} from '@angular/core';
import { TeachersService } from '@schoolium/data-access';
import type { Teacher } from '@schoolium/shared/types';
import { AppCard, AppIcon, AppTable, type TableColumn } from '@schoolium/ui';

interface Row {
  name: string;
  nationalId: string;
}

@Component({
  selector: 'dash-teachers',
  standalone: true,
  imports: [AppCard, AppIcon, AppTable],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mx-auto flex max-w-5xl flex-col gap-4 p-4 lg:p-6">
      <h1 class="text-2xl font-bold">معلمان</h1>
      <app-card title="فهرست معلمان">
        @if (loading()) {
          <p class="text-muted-foreground">در حال بارگذاری…</p>
        } @else if (error()) {
          <p class="text-destructive">{{ error() }}</p>
        } @else if (rows().length === 0) {
          <div
            class="flex flex-col items-center gap-2 py-6 text-muted-foreground"
          >
            <app-icon name="lucideGraduationCap" size="24" />
            <p class="text-muted-foreground">موردی یافت نشد.</p>
          </div>
        } @else {
          <app-table [columns]="columns" [rows]="rows()" [clickable]="false" />
        }
      </app-card>
    </section>
  `,
})
export class TeachersComponent implements OnInit {
  private readonly service = inject(TeachersService);

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly rows = signal<Row[]>([]);

  readonly columns: TableColumn<Row>[] = [
    { key: 'name', header: 'نام' },
    { key: 'nationalId', header: 'کد ملی' },
  ];

  ngOnInit(): void {
    this.service.list().subscribe({
      next: (data: Teacher[]) => {
        this.rows.set(
          data.map((t) => ({
            name: t.fullName,
            nationalId: t.nationalId ?? '—',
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
