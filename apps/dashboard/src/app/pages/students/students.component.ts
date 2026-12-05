import {
  ChangeDetectionStrategy,
  Component,
  inject,
  type OnInit,
  signal,
  viewChild,
} from '@angular/core';
import {
  AuthService,
  SchoolsService,
  StudentsService,
} from '@schoolium/data-access';
import type { School, Student } from '@schoolium/shared/types';
import {
  AppButton,
  AppCard,
  AppDialog,
  AppIcon,
  AppInput,
  AppTable,
  type TableColumn,
} from '@schoolium/ui';

interface Row {
  id: string;
  name: string;
  gradeLevel: string;
}

@Component({
  selector: 'dash-students',
  standalone: true,
  imports: [AppButton, AppCard, AppDialog, AppIcon, AppInput, AppTable],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mx-auto flex max-w-5xl flex-col gap-4 p-4 lg:p-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h1 class="text-2xl font-bold">دانش‌آموزان</h1>
        @if (!isDemo()) {
          <app-button (click)="openAdd()">افزودن دانش‌آموز</app-button>
        }
      </div>

      <app-card
        title="فهرست دانش‌آموزان"
        [description]="
          isDemo()
            ? 'دانش‌آموزان مدرسهٔ نمونه — فقط مشاهده'
            : 'برای ویرایش روی هر ردیف کلیک کنید'
        "
      >
        @if (loading()) {
          <p class="text-muted-foreground">در حال بارگذاری…</p>
        } @else if (error()) {
          <p class="text-destructive">{{ error() }}</p>
        } @else if (rows().length === 0) {
          <div
            class="flex flex-col items-center gap-2 py-6 text-muted-foreground"
          >
            <app-icon name="lucideUsers" size="24" />
            <p class="text-muted-foreground">موردی یافت نشد.</p>
          </div>
        } @else {
          <app-table
            [columns]="columns"
            [rows]="rows()"
            [clickable]="!isDemo()"
            (rowClick)="openEdit($event)"
          />
        }
      </app-card>

      <app-dialog
        #dlg
        [title]="editingId() ? 'ویرایش دانش‌آموز' : 'افزودن دانش‌آموز'"
        description="نام، پایه و مدرسه‌ی دانش‌آموز را وارد کنید."
      >
        <div class="flex flex-col gap-4 py-1">
          <label class="flex flex-col gap-1.5 text-sm">
            <span class="font-medium">مدرسه</span>
            <select
              class="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              [value]="formSchool()"
              (change)="formSchool.set($any($event.target).value)"
            >
              @for (s of schools(); track s.id) {
                <option [value]="s.id">{{ s.name }}</option>
              }
            </select>
          </label>

          <app-input
            label="نام و نام خانوادگی"
            placeholder="مثلاً علی رضایی"
            [(value)]="formName"
          />
          <app-input
            label="پایه تحصیلی"
            placeholder="مثلاً پایه پنجم"
            [(value)]="formLevel"
          />

          @if (formError()) {
            <p class="text-sm text-destructive">{{ formError() }}</p>
          }
        </div>

        <div appDialogFooter class="flex w-full justify-end gap-2">
          <app-button variant="ghost" (click)="dlg.close()">انصراف</app-button>
          <app-button (click)="save()" [disabled]="saving()">
            {{ saving() ? 'در حال ذخیره…' : 'ذخیره' }}
          </app-button>
        </div>
      </app-dialog>
    </section>
  `,
})
export class StudentsComponent implements OnInit {
  private readonly service = inject(StudentsService);
  private readonly schoolsService = inject(SchoolsService);
  readonly isDemo = inject(AuthService).isDemo;

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly rows = signal<Row[]>([]);
  readonly schools = signal<School[]>([]);

  private readonly dlg = viewChild.required(AppDialog);
  readonly editingId = signal<string | null>(null);
  readonly formSchool = signal('');
  readonly formName = signal('');
  readonly formLevel = signal('');
  readonly saving = signal(false);
  readonly formError = signal<string | null>(null);

  readonly columns: TableColumn<Row>[] = [
    { key: 'name', header: 'نام' },
    { key: 'gradeLevel', header: 'پایه' },
  ];

  ngOnInit(): void {
    this.schoolsService.list().subscribe({
      next: (schools) => {
        this.schools.set(schools);
        if (!this.formSchool() && schools[0])
          this.formSchool.set(schools[0].id);
      },
      error: () => this.schools.set([]),
    });
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.service.list().subscribe({
      next: (data: Student[]) => {
        this.rows.set(
          data.map((s) => ({
            id: s.id,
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

  openAdd(): void {
    if (this.isDemo()) return;
    this.editingId.set(null);
    this.formName.set('');
    this.formLevel.set('');
    if (!this.formSchool()) {
      const first = this.schools()[0];
      if (first) this.formSchool.set(first.id);
    }
    this.formError.set(null);
    this.dlg().open();
  }

  openEdit(row: Row): void {
    if (this.isDemo()) return;
    this.editingId.set(row.id);
    this.formName.set(row.name);
    this.formLevel.set(row.gradeLevel === '—' ? '' : row.gradeLevel);
    this.formError.set(null);
    this.dlg().open();
  }

  save(): void {
    const name = this.formName().trim();
    if (!name) {
      this.formError.set('نام دانش‌آموز الزامی است.');
      return;
    }
    const id = this.editingId();
    if (id) {
      this.saving.set(true);
      this.service
        .update(id, {
          fullName: name,
          gradeLevel: this.formLevel().trim() || undefined,
        })
        .subscribe({
          next: () => this.afterSave(),
          error: () => this.saveFailed(),
        });
    } else {
      const schoolId = this.formSchool();
      if (!schoolId) {
        this.formError.set('انتخاب مدرسه الزامی است.');
        return;
      }
      this.saving.set(true);
      this.service
        .create({
          schoolId,
          fullName: name,
          gradeLevel: this.formLevel().trim() || undefined,
        })
        .subscribe({
          next: () => this.afterSave(),
          error: () => this.saveFailed(),
        });
    }
  }

  private afterSave(): void {
    this.saving.set(false);
    this.dlg().close();
    this.load();
  }

  private saveFailed(): void {
    this.saving.set(false);
    this.formError.set('ذخیره‌سازی ناموفق بود.');
  }
}
