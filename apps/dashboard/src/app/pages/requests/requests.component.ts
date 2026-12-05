import {
  ChangeDetectionStrategy,
  Component,
  inject,
  type OnInit,
  signal,
} from '@angular/core';
import { RequestService } from '@schoolium/data-access';
import type { SiteRequest } from '@schoolium/shared/types';
import { AppCard, AppIcon, AppTable, type TableColumn } from '@schoolium/ui';

interface Row {
  name: string;
  contact: string;
  school: string;
  plan: string;
  when: string;
  message: string;
}

@Component({
  selector: 'dash-requests',
  standalone: true,
  imports: [AppCard, AppIcon, AppTable],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mx-auto flex max-w-5xl flex-col gap-4 p-4 lg:p-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h1 class="text-2xl font-bold">درخواست‌های سایت</h1>
        <span class="text-sm text-muted-foreground"
          >{{ rows().length }} درخواست</span
        >
      </div>

      <app-card
        title="مدرسه‌هایی که درخواست سایت داده‌اند"
        description="برای تماس با آن‌ها از ستون راه تماس استفاده کنید"
      >
        @if (loading()) {
          <p class="text-muted-foreground">در حال بارگذاری…</p>
        } @else if (error()) {
          <p class="text-destructive">{{ error() }}</p>
        } @else if (rows().length === 0) {
          <div
            class="flex flex-col items-center gap-2 py-6 text-muted-foreground"
          >
            <app-icon name="lucideFileText" size="24" />
            <p class="text-muted-foreground">هنوز درخواستی ثبت نشده است.</p>
          </div>
        } @else {
          <app-table [columns]="columns" [rows]="rows()" [clickable]="false" />
        }
      </app-card>
    </section>
  `,
})
export class RequestsComponent implements OnInit {
  private readonly service = inject(RequestService);

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly rows = signal<Row[]>([]);

  readonly columns: TableColumn<Row>[] = [
    { key: 'name', header: 'نام' },
    { key: 'contact', header: 'راه تماس' },
    { key: 'school', header: 'مدرسه' },
    { key: 'plan', header: 'پلن' },
    { key: 'when', header: 'تاریخ' },
    { key: 'message', header: 'توضیحات' },
  ];

  ngOnInit(): void {
    this.service.list().subscribe({
      next: (data: SiteRequest[]) => {
        this.rows.set(
          data.map((r) => ({
            name: r.fullName,
            contact: r.contact,
            school: r.schoolName ?? '—',
            plan: r.plan ?? '—',
            when: this.formatDate(r.createdAt),
            message: r.message ?? '—',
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

  private formatDate(iso: string): string {
    try {
      return new Intl.DateTimeFormat('fa-IR', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: 'Asia/Tehran',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  }
}
