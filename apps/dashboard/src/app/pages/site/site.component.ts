import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  type OnInit,
  signal,
} from '@angular/core';
import {
  AuthService,
  SchoolSiteService,
  SchoolsService,
} from '@schoolium/data-access';
import type { School, SchoolNews, SiteSettings } from '@schoolium/shared/types';
import { AppButton, AppCard, AppIcon, AppInput } from '@schoolium/ui';

const PLATFORM_DOMAIN = 'schoolium.ir';
const FIELD =
  'w-full rounded-lg border border-input bg-card px-3 py-2 text-sm outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';

/** Server messages are Persian; fall back to a generic one. */
function messageOf(e: unknown): string {
  const body = (e as { error?: { message?: string | string[] } })?.error;
  const m = body?.message;
  if (Array.isArray(m)) return m.join('، ');
  return m ?? 'ذخیره انجام نشد. دوباره تلاش کنید.';
}

@Component({
  selector: 'dash-site',
  standalone: true,
  imports: [AppButton, AppCard, AppIcon, AppInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mx-auto flex max-w-5xl flex-col gap-4 p-4 lg:p-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-2xl font-bold">سایت مدرسه</h1>
          <p class="text-sm text-muted-foreground">
            تنظیمات و اخبار سایت عمومی مدرسه با تمپلیت پیش‌فرض
          </p>
        </div>
        @if (schools().length > 1) {
          <select
            class="rounded-lg border border-input bg-card px-3 py-2 text-sm"
            aria-label="مدرسه"
            (change)="pick($any($event.target).value)"
          >
            @for (s of schools(); track s.id) {
              <option [value]="s.id" [selected]="s.id === schoolId()">
                {{ s.name }}
              </option>
            }
          </select>
        }
      </div>

      @if (loading()) {
        <p class="text-muted-foreground">در حال بارگذاری…</p>
      } @else if (loadError()) {
        <p class="text-destructive">{{ loadError() }}</p>
      } @else if (!schoolId()) {
        <div
          class="flex flex-col items-center gap-2 py-6 text-muted-foreground"
        >
          <app-icon name="lucideGlobe" size="24" />
          <p>مدرسه‌ای برای مدیریت یافت نشد.</p>
        </div>
      } @else {
        <app-card
          title="تنظیمات سایت"
          description="اطلاعاتی که در سایت عمومی نمایش داده می‌شود"
        >
          <form class="flex flex-col gap-4" (submit)="save($event)">
            <div class="flex flex-col gap-1.5">
              <app-input
                label="زیردامنه"
                placeholder="مثلاً rajaei"
                [value]="form().subdomain"
                (valueChange)="patch({ subdomain: $event })"
              />
              <p class="text-xs text-muted-foreground" dir="ltr">
                {{ (form().subdomain || 'your-school') + '.' + domain }}
              </p>
              @if (subdomainLocked()) {
                <p class="text-xs text-muted-foreground">
                  تغییر زیردامنه فقط توسط مدیر پلتفرم ممکن است.
                </p>
              }
            </div>
            <app-input
              label="شعار کوتاه"
              [value]="form().tagline"
              (valueChange)="patch({ tagline: $event })"
            />
            <div class="flex flex-col gap-1.5">
              <label class="text-sm font-medium" for="about">معرفی مدرسه</label>
              <textarea
                id="about"
                rows="5"
                [class]="field"
                [value]="form().about"
                (input)="patch({ about: $any($event.target).value })"
              ></textarea>
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <app-input
                label="تلفن"
                [value]="form().phone"
                (valueChange)="patch({ phone: $event })"
              />
              <app-input
                label="نشانی"
                [value]="form().address"
                (valueChange)="patch({ address: $event })"
              />
              <app-input
                label="نشانی لوگو (https)"
                placeholder="https://…"
                [value]="form().logoUrl"
                (valueChange)="patch({ logoUrl: $event })"
              />
              <div class="flex flex-col gap-1.5">
                <label class="text-sm font-medium" for="color">رنگ برند</label>
                <input
                  id="color"
                  type="color"
                  class="h-9 w-full cursor-pointer rounded-lg border border-input bg-card p-1"
                  [value]="form().brandColor"
                  (input)="patch({ brandColor: $any($event.target).value })"
                />
              </div>
            </div>
            <label class="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                class="h-4 w-4 accent-primary"
                [checked]="form().published"
                (change)="patch({ published: $any($event.target).checked })"
              />
              منتشر شود (سایت برای عموم قابل مشاهده باشد)
            </label>
            @if (message(); as m) {
              <p
                class="text-sm"
                [class.text-destructive]="m.error"
                [class.text-muted-foreground]="!m.error"
              >
                {{ m.text }}
              </p>
            }
            @if (!isDemo()) {
              <div>
                <app-button type="submit" [disabled]="saving()"
                  >ذخیره تنظیمات</app-button
                >
              </div>
            }
          </form>
        </app-card>

        <app-card title="اخبار" description="خبرهای منتشرشده در سایت عمومی">
          @if (!isDemo()) {
            <form
              class="mb-4 flex flex-col gap-3 rounded-lg border border-border p-3"
              (submit)="saveNews($event)"
            >
              <app-input
                label="عنوان خبر"
                [value]="newsForm().title"
                (valueChange)="patchNews({ title: $event })"
              />
              <div class="flex flex-col gap-1.5">
                <label class="text-sm font-medium" for="body">متن خبر</label>
                <textarea
                  id="body"
                  rows="4"
                  [class]="field"
                  [value]="newsForm().body"
                  (input)="patchNews({ body: $any($event.target).value })"
                ></textarea>
              </div>
              <label class="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  class="h-4 w-4 accent-primary"
                  [checked]="newsForm().published"
                  (change)="
                    patchNews({ published: $any($event.target).checked })
                  "
                />
                منتشر شود
              </label>
              @if (newsMessage(); as m) {
                <p class="text-sm text-destructive">{{ m }}</p>
              }
              <div class="flex gap-2">
                <app-button type="submit" [disabled]="saving()">
                  {{ editingId() ? 'ذخیرهٔ تغییرات' : 'افزودن خبر' }}
                </app-button>
                @if (editingId()) {
                  <app-button
                    type="button"
                    variant="outline"
                    (click)="cancelEdit()"
                    >انصراف</app-button
                  >
                }
              </div>
            </form>
          }

          @if (news().length === 0) {
            <div
              class="flex flex-col items-center gap-2 py-6 text-muted-foreground"
            >
              <app-icon name="lucideFileText" size="24" />
              <p>هنوز خبری ثبت نشده است.</p>
            </div>
          } @else {
            <ul class="flex flex-col divide-y divide-border">
              @for (n of news(); track n.id) {
                <li
                  class="flex flex-wrap items-center justify-between gap-2 py-3"
                >
                  <div class="min-w-0">
                    <p class="truncate font-medium">{{ n.title }}</p>
                    <p class="text-xs text-muted-foreground">
                      {{ n.published ? 'منتشر شده' : 'پیش‌نویس' }} ·
                      {{ date(n.createdAt) }}
                    </p>
                  </div>
                  @if (!isDemo()) {
                    <div class="flex gap-2">
                      <app-button variant="outline" size="sm" (click)="edit(n)"
                        >ویرایش</app-button
                      >
                      <app-button
                        variant="outline"
                        size="sm"
                        (click)="remove(n)"
                        >حذف</app-button
                      >
                    </div>
                  }
                </li>
              }
            </ul>
          }
        </app-card>
      }
    </section>
  `,
})
export class SiteComponent implements OnInit {
  private readonly schoolsApi = inject(SchoolsService);
  private readonly siteApi = inject(SchoolSiteService);
  private readonly auth = inject(AuthService);

  readonly isDemo = this.auth.isDemo;
  readonly domain = PLATFORM_DOMAIN;
  readonly field = FIELD;

  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly schools = signal<School[]>([]);
  readonly schoolId = signal<string | null>(null);
  readonly saving = signal(false);
  readonly message = signal<{ text: string; error: boolean } | null>(null);
  readonly newsMessage = signal<string | null>(null);
  readonly news = signal<SchoolNews[]>([]);
  readonly editingId = signal<string | null>(null);

  private readonly saved = signal<SiteSettings | null>(null);
  readonly form = signal({
    subdomain: '',
    tagline: '',
    about: '',
    phone: '',
    address: '',
    logoUrl: '',
    brandColor: '#1f6b3a',
    published: false,
  });
  readonly newsForm = signal({ title: '', body: '', published: true });

  /** A school admin cannot rename an assigned subdomain (the API enforces it too). */
  readonly subdomainLocked = computed(
    () => !!this.saved()?.subdomain && this.auth.user()?.role !== 'SUPER_ADMIN',
  );

  readonly date = (iso: string) =>
    new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium' }).format(
      new Date(iso),
    );

  ngOnInit() {
    this.schoolsApi.list().subscribe({
      next: (rows) => {
        this.schools.set(rows);
        const first = rows[0]?.id ?? null;
        this.schoolId.set(first);
        if (first) this.loadSchool(first);
        else this.loading.set(false);
      },
      error: () => {
        this.loadError.set('امکان اتصال به سرور نیست.');
        this.loading.set(false);
      },
    });
  }

  pick(id: string) {
    this.schoolId.set(id);
    this.loading.set(true);
    this.loadSchool(id);
  }

  patch(v: Partial<ReturnType<typeof this.form>>) {
    this.form.update((f) => ({ ...f, ...v }));
  }

  patchNews(v: Partial<ReturnType<typeof this.newsForm>>) {
    this.newsForm.update((f) => ({ ...f, ...v }));
  }

  save(event: Event) {
    event.preventDefault();
    const id = this.schoolId();
    if (!id || this.isDemo()) return;
    const f = this.form();
    this.saving.set(true);
    this.message.set(null);
    this.siteApi
      .saveSettings(id, {
        ...(this.subdomainLocked() || !f.subdomain.trim()
          ? {}
          : { subdomain: f.subdomain.trim().toLowerCase() }),
        tagline: f.tagline,
        about: f.about,
        phone: f.phone,
        address: f.address,
        logoUrl: f.logoUrl,
        brandColor: f.brandColor,
        published: f.published,
      })
      .subscribe({
        next: (s) => {
          this.applySettings(s);
          this.message.set({ text: 'ذخیره شد.', error: false });
          this.saving.set(false);
        },
        error: (e) => {
          this.message.set({ text: messageOf(e), error: true });
          this.saving.set(false);
        },
      });
  }

  saveNews(event: Event) {
    event.preventDefault();
    const id = this.schoolId();
    if (!id || this.isDemo()) return;
    const f = this.newsForm();
    if (!f.title.trim() || !f.body.trim()) {
      this.newsMessage.set('عنوان و متن خبر الزامی است.');
      return;
    }
    this.saving.set(true);
    this.newsMessage.set(null);
    const editing = this.editingId();
    const req = editing
      ? this.siteApi.updateNews(id, editing, f)
      : this.siteApi.createNews(id, f);
    req.subscribe({
      next: () => {
        this.cancelEdit();
        this.saving.set(false);
        this.reloadNews(id);
      },
      error: (e) => {
        this.newsMessage.set(messageOf(e));
        this.saving.set(false);
      },
    });
  }

  edit(n: SchoolNews) {
    this.editingId.set(n.id);
    this.newsForm.set({ title: n.title, body: n.body, published: n.published });
  }

  cancelEdit() {
    this.editingId.set(null);
    this.newsForm.set({ title: '', body: '', published: true });
  }

  remove(n: SchoolNews) {
    const id = this.schoolId();
    if (!id || !confirm(`خبر «${n.title}» حذف شود؟`)) return;
    this.siteApi.removeNews(id, n.id).subscribe({
      next: () => this.reloadNews(id),
      error: (e) => this.newsMessage.set(messageOf(e)),
    });
  }

  private loadSchool(id: string) {
    this.loadError.set(null);
    this.siteApi.getSettings(id).subscribe({
      next: (s) => {
        this.applySettings(s);
        this.reloadNews(id, () => this.loading.set(false));
      },
      error: () => {
        this.loadError.set('دسترسی به تنظیمات سایت این مدرسه ممکن نیست.');
        this.loading.set(false);
      },
    });
  }

  private reloadNews(id: string, done?: () => void) {
    this.siteApi.listNews(id).subscribe({
      next: (rows) => {
        this.news.set(rows);
        done?.();
      },
      error: () => done?.(),
    });
  }

  private applySettings(s: SiteSettings) {
    this.saved.set(s);
    this.form.set({
      subdomain: s.subdomain ?? '',
      tagline: s.tagline ?? '',
      about: s.about ?? '',
      phone: s.phone ?? '',
      address: s.address ?? '',
      logoUrl: s.logoUrl ?? '',
      brandColor: s.brandColor,
      published: s.published,
    });
  }
}
