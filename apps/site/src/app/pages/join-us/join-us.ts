import { Component, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NavbarComponent } from '../../components/navbar/navbar';
import { FooterComponent } from '../../components/footer/footer';
import { database } from '../../core/database';
import { SiteThemeService } from '../../core/site-theme.service';

@Component({
  selector: 'gam-join-us',
  templateUrl: './join-us.html',
  styleUrl: './join-us.scss',
  imports: [FormsModule, NavbarComponent, FooterComponent],
})
export class JoinUsPage {
  private readonly theme = inject(SiteThemeService);
  readonly schoolLabel = computed(
    () => this.theme.config().schoolName || 'مدرسه',
  );
  readonly degrees = ['دیپلم', 'کاردانی', 'کارشناسی', 'کارشناسی ارشد', 'دکتری'];

  readonly roles = [
    'معلم هنرستان',
    'معلم دبیرستان',
    'معاون آموزشی',
    'معاون پرورشی',
    'مشاور',
    'سرایدار',
    'سایر',
  ];

  private document = inject(DOCUMENT);

  submitting = signal(false);
  submitted = signal(false);
  error = signal<string | null>(null);
  consent = signal(false);

  form = {
    full_name: '',
    father_name: '',
    national_id: '',
    birth_date: '',
    gender: '',
    marital_status: '',
    phone: '',
    emergency_phone: '',
    city: '',
    address: '',

    degree: '',
    field_of_study: '',
    specialization: '',
    university: '',
    graduation_year: '',
    gpa: '',

    desired_role: '',
    desired_role_other: '',
    teachable_subjects: '',
    teachable_grades: '',

    // the yes/no gate starts unanswered so «خیر» is a deliberate choice
    has_experience: null as boolean | null,
    years_experience: '',
    last_workplace: '',
    previous_levels: '',

    courses: '',
    extra_skills: '',

    successful_teacher_traits: '',
    motivation_method: '',
    why_gam: '',
  };

  /**
   * Every question on the form has to be answered, so the checks are listed in
   * page order and the first unanswered one is what the applicant is sent to.
   * The teaching-history questions only count once «بله» is picked.
   */
  private checks(): { id: string; label: string; answered: boolean }[] {
    const f = this.form;
    const filled = (value: string) => value.trim().length > 0;

    return [
      {
        id: 'ja-name',
        label: 'نام و نام خانوادگی',
        answered: filled(f.full_name),
      },
      { id: 'ja-father', label: 'نام پدر', answered: filled(f.father_name) },
      { id: 'ja-nid', label: 'کد ملی', answered: filled(f.national_id) },
      { id: 'ja-birth', label: 'تاریخ تولد', answered: filled(f.birth_date) },
      { id: 'ja-gender', label: 'جنسیت', answered: filled(f.gender) },
      {
        id: 'ja-marital',
        label: 'وضعیت تأهل',
        answered: filled(f.marital_status),
      },
      { id: 'ja-phone', label: 'شماره همراه', answered: filled(f.phone) },
      {
        id: 'ja-emergency',
        label: 'شماره تماس اضطراری',
        answered: filled(f.emergency_phone),
      },
      { id: 'ja-city', label: 'شهر محل سکونت', answered: filled(f.city) },
      {
        id: 'ja-address',
        label: 'آدرس محل سکونت',
        answered: filled(f.address),
      },

      {
        id: 'ja-degree',
        label: 'آخرین مدرک تحصیلی',
        answered: filled(f.degree),
      },
      {
        id: 'ja-field',
        label: 'رشته تحصیلی',
        answered: filled(f.field_of_study),
      },
      { id: 'ja-spec', label: 'گرایش', answered: filled(f.specialization) },
      {
        id: 'ja-uni',
        label: 'نام دانشگاه / مرکز آموزشی',
        answered: filled(f.university),
      },
      {
        id: 'ja-gradyear',
        label: 'سال فارغ‌التحصیلی',
        answered: filled(f.graduation_year),
      },
      {
        id: 'ja-gpa',
        label: 'معدل آخرین مدرک تحصیلی',
        answered: filled(f.gpa),
      },

      {
        id: 'ja-role',
        label: 'بخش مورد تقاضا برای همکاری',
        answered: filled(f.desired_role),
      },
      {
        id: 'ja-roleother',
        label: 'بخش مورد نظر شما',
        answered: f.desired_role !== 'سایر' || filled(f.desired_role_other),
      },
      {
        id: 'ja-subjects',
        label: 'درس یا حوزه تخصصی قابل تدریس',
        answered: filled(f.teachable_subjects),
      },
      {
        id: 'ja-grades',
        label: 'پایه‌های قابل تدریس',
        answered: filled(f.teachable_grades),
      },

      {
        id: 'ja-hasexp',
        label: 'سابقه تدریس',
        answered: f.has_experience !== null,
      },
      {
        id: 'ja-years',
        label: 'تعداد سال‌های سابقه تدریس',
        answered: !f.has_experience || filled(f.years_experience),
      },
      {
        id: 'ja-workplace',
        label: 'آخرین محل فعالیت آموزشی',
        answered: !f.has_experience || filled(f.last_workplace),
      },
      {
        id: 'ja-levels',
        label: 'مقطع و پایه دانش‌آموزان قبلی',
        answered: !f.has_experience || filled(f.previous_levels),
      },

      {
        id: 'ja-courses',
        label: 'دوره‌ها و مدارک آموزشی گذرانده شده',
        answered: filled(f.courses),
      },
      {
        id: 'ja-skills',
        label: 'مهارت‌های جانبی',
        answered: filled(f.extra_skills),
      },

      {
        id: 'ja-traits',
        label: 'ویژگی‌های یک معلم موفق',
        answered: filled(f.successful_teacher_traits),
      },
      {
        id: 'ja-motivation',
        label: 'روش ایجاد انگیزه در دانش‌آموزان',
        answered: filled(f.motivation_method),
      },
      {
        id: 'ja-why',
        label: `دلیل علاقه به همکاری با ${this.schoolLabel()}`,
        answered: filled(f.why_gam),
      },
    ];
  }

  /** send the applicant to the question they skipped */
  private reveal(id: string): void {
    const el = this.document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      el.focus({ preventScroll: true });
    }
  }

  async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.submitting()) return;

    const missing = this.checks().find((check) => !check.answered);
    if (missing) {
      this.error.set(
        `پاسخ به همه‌ی سؤال‌ها الزامی است — «${missing.label}» را کامل کنید.`,
      );
      this.reveal(missing.id);
      return;
    }

    if (!this.consent()) {
      this.error.set('برای ثبت درخواست، تأیید صحت اطلاعات الزامی است.');
      return;
    }

    this.submitting.set(true);
    this.error.set(null);

    // the teaching-history answers only make sense when the applicant has experience
    const payload = {
      ...this.form,
      // the column is NOT NULL; validation above guarantees a real answer
      has_experience: !!this.form.has_experience,
      years_experience: this.form.has_experience
        ? this.form.years_experience
        : '',
      last_workplace: this.form.has_experience ? this.form.last_workplace : '',
      previous_levels: this.form.has_experience
        ? this.form.previous_levels
        : '',
      desired_role_other:
        this.form.desired_role === 'سایر' ? this.form.desired_role_other : '',
    };

    const { error } = await database
      .from('teacher_applications')
      .insert(payload);

    this.submitting.set(false);

    if (error) {
      this.error.set(
        error.message?.includes('نمونه')
          ? error.message
          : 'ثبت درخواست ناموفق بود. لطفاً دوباره تلاش کنید.',
      );
      return;
    }

    this.submitted.set(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}
