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
  ClassesService,
  GradesService,
  StudentsService,
} from '@schoolium/data-access';
import type { Grade, SchoolClass, Student } from '@schoolium/shared/types';
import {
  AppButton,
  AppCard,
  AppDialog,
  AppIcon,
  AppInput,
  AppTable,
  formatFaNumber,
  type TableColumn,
} from '@schoolium/ui';

interface Row {
  id: string;
  student: string;
  cls: string;
  score: string;
  weight: string;
  studentId: string;
  classId: string;
  scoreNum: number;
  weightNum: number;
}

@Component({
  selector: 'dash-grades',
  standalone: true,
  imports: [AppButton, AppCard, AppDialog, AppIcon, AppInput, AppTable],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mx-auto flex max-w-5xl flex-col gap-4 p-4 lg:p-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h1 class="text-2xl font-bold">نمرات</h1>
        @if (!isDemo()) {
          <app-button (click)="openAdd()">افزودن نمره</app-button>
        }
      </div>

      <app-card
        title="فهرست نمرات"
        [description]="
          isDemo()
            ? 'نمرات مدرسهٔ نمونه — فقط مشاهده؛ اعداد فارسی'
            : 'نمرات به رقم فارسی نمایش داده می‌شوند؛ برای ویرایش روی ردیف کلیک کنید'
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
            <app-icon name="lucideClipboardList" size="24" />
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
        [title]="editingId() ? 'ویرایش نمره' : 'افزودن نمره'"
        description="دانش‌آموز، کلاس، نمره و وزن را مشخص کنید."
      >
        <div class="flex flex-col gap-4 py-1">
          <label class="flex flex-col gap-1.5 text-sm">
            <span class="font-medium">دانش‌آموز</span>
            <select
              class="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              [value]="formStudent()"
              (change)="formStudent.set($any($event.target).value)"
            >
              @for (s of students(); track s.id) {
                <option [value]="s.id">{{ s.fullName }}</option>
              }
            </select>
          </label>

          <label class="flex flex-col gap-1.5 text-sm">
            <span class="font-medium">کلاس</span>
            <select
              class="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              [value]="formClass()"
              (change)="formClass.set($any($event.target).value)"
            >
              @for (c of classes(); track c.id) {
                <option [value]="c.id">{{ c.name }} — {{ c.subject }}</option>
              }
            </select>
          </label>

          <div class="grid grid-cols-2 gap-3">
            <app-input
              label="نمره (۰ تا ۲۰)"
              type="number"
              placeholder="18"
              [(value)]="formScore"
            />
            <app-input
              label="وزن"
              type="number"
              placeholder="1"
              [(value)]="formWeight"
            />
          </div>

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
export class GradesComponent implements OnInit {
  private readonly service = inject(GradesService);
  private readonly studentsService = inject(StudentsService);
  private readonly classesService = inject(ClassesService);
  readonly isDemo = inject(AuthService).isDemo;

  private readonly dlg = viewChild.required(AppDialog);

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly rows = signal<Row[]>([]);
  readonly students = signal<Student[]>([]);
  readonly classes = signal<SchoolClass[]>([]);

  readonly editingId = signal<string | null>(null);
  readonly formStudent = signal('');
  readonly formClass = signal('');
  readonly formScore = signal('');
  readonly formWeight = signal('1');
  readonly saving = signal(false);
  readonly formError = signal<string | null>(null);

  readonly columns: TableColumn<Row>[] = [
    { key: 'student', header: 'دانش‌آموز' },
    { key: 'cls', header: 'کلاس' },
    { key: 'score', header: 'نمره' },
    { key: 'weight', header: 'وزن' },
  ];

  ngOnInit(): void {
    this.studentsService.list().subscribe({
      next: (s) => {
        this.students.set(s);
        if (!this.formStudent() && s[0]) this.formStudent.set(s[0].id);
      },
      error: () => this.students.set([]),
    });
    this.classesService.list().subscribe({
      next: (c) => {
        this.classes.set(c);
        if (!this.formClass() && c[0]) this.formClass.set(c[0].id);
      },
      error: () => this.classes.set([]),
    });
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.service.list().subscribe({
      next: (data: Grade[]) => {
        this.rows.set(
          data.map((g) => ({
            id: g.id,
            student: g.studentName ?? g.studentId.slice(0, 8),
            cls: g.className ?? g.classId.slice(0, 8),
            score: formatFaNumber(g.score, { maximumFractionDigits: 2 }),
            weight: formatFaNumber(g.weight),
            studentId: g.studentId,
            classId: g.classId,
            scoreNum: g.score,
            weightNum: g.weight,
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
    this.formScore.set('');
    this.formWeight.set('1');
    if (!this.formStudent()) {
      const s = this.students()[0];
      if (s) this.formStudent.set(s.id);
    }
    if (!this.formClass()) {
      const c = this.classes()[0];
      if (c) this.formClass.set(c.id);
    }
    this.formError.set(null);
    this.dlg().open();
  }

  openEdit(row: Row): void {
    if (this.isDemo()) return;
    this.editingId.set(row.id);
    this.formStudent.set(row.studentId);
    this.formClass.set(row.classId);
    this.formScore.set(String(row.scoreNum));
    this.formWeight.set(String(row.weightNum));
    this.formError.set(null);
    this.dlg().open();
  }

  save(): void {
    const score = Number(this.formScore());
    if (!this.formStudent() || !this.formClass()) {
      this.formError.set('انتخاب دانش‌آموز و کلاس الزامی است.');
      return;
    }
    if (Number.isNaN(score) || score < 0 || score > 20) {
      this.formError.set('نمره باید عددی بین ۰ تا ۲۰ باشد.');
      return;
    }
    const weight = Number(this.formWeight()) || 1;
    const id = this.editingId();
    this.saving.set(true);
    const req = id
      ? this.service.update(id, {
          studentId: this.formStudent(),
          classId: this.formClass(),
          score,
          weight,
        })
      : this.service.create({
          studentId: this.formStudent(),
          classId: this.formClass(),
          score,
          weight,
        });
    req.subscribe({
      next: () => this.afterSave(),
      error: () => this.saveFailed(),
    });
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
