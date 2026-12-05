import {
  ChangeDetectionStrategy,
  Component,
  inject,
  type OnInit,
  signal,
} from '@angular/core';
import { AuthService, ClassesService } from '@schoolium/data-access';
import type { SchoolClass } from '@schoolium/shared/types';
import {
  AppButton,
  AppCard,
  AppIcon,
  AppTable,
  FaNumberPipe,
  formatFaNumber,
  type TableColumn,
} from '@schoolium/ui';

/** Presentation row: numbers are already localized at the display boundary. */
interface ClassRow {
  name: string;
  subject: string;
  seats: string;
  status: string;
}

function toRow(c: SchoolClass): ClassRow {
  const full = c.enrolledCount >= c.capacity;
  return {
    name: c.name,
    subject: c.subject,
    seats: `${formatFaNumber(c.enrolledCount)} / ${formatFaNumber(c.capacity)}`,
    status: full ? 'تکمیل' : 'جای خالی',
  };
}

@Component({
  selector: 'dash-classes',
  standalone: true,
  imports: [AppCard, AppIcon, AppTable, AppButton, FaNumberPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mx-auto flex max-w-5xl flex-col gap-4 p-4 lg:p-6">
      <div class="flex items-center justify-between">
        <div>
          <h1 class="text-2xl font-bold">کلاس‌ها</h1>
          <p class="text-sm text-muted-foreground">
            مجموع ثبت‌نام‌ها: {{ totalEnrolled() | faNumber }} دانش‌آموز
          </p>
        </div>
        @if (!isDemo()) {
          <app-button>افزودن کلاس</app-button>
        }
      </div>

      <app-card
        title="فهرست کلاس‌ها"
        description="وضعیت ظرفیت و ثبت‌نام هر کلاس"
      >
        @if (loading()) {
          <p class="text-muted-foreground">در حال بارگذاری…</p>
        } @else if (error()) {
          <p class="text-destructive">{{ error() }}</p>
        } @else if (rows().length === 0) {
          <div
            class="flex flex-col items-center gap-2 py-6 text-muted-foreground"
          >
            <app-icon name="lucideSchool" size="24" />
            <p class="text-muted-foreground">هنوز کلاسی ثبت نشده است.</p>
          </div>
        } @else {
          <app-table [columns]="columns" [rows]="rows()" [clickable]="false" />
        }
      </app-card>
    </section>
  `,
})
export class ClassesComponent implements OnInit {
  private readonly classes = inject(ClassesService);
  readonly isDemo = inject(AuthService).isDemo;

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly rows = signal<ClassRow[]>([]);
  readonly totalEnrolled = signal(0);

  readonly columns: TableColumn<ClassRow>[] = [
    { key: 'name', header: 'کلاس' },
    { key: 'subject', header: 'درس' },
    { key: 'seats', header: 'ظرفیت (ثبت‌نام/کل)' },
    { key: 'status', header: 'وضعیت' },
  ];

  ngOnInit() {
    this.classes.list().subscribe({
      next: (data) => {
        this.rows.set(data.map(toRow));
        this.totalEnrolled.set(
          data.reduce((sum, c) => sum + c.enrolledCount, 0),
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
