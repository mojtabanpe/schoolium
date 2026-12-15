import { Component, computed, inject, signal } from '@angular/core';
import { environment } from '../../../environments/environment';
import { DOCUMENT } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NavbarComponent } from '../../components/navbar/navbar';
import { FooterComponent } from '../../components/footer/footer';
import { database } from '../../core/database';
import { SiteThemeService } from '../../core/site-theme.service';
import {
  gradeMatchesLevel,
  gradesForSchoolLevel,
  syncGradeWithLevel,
} from './preregister-level';

const OTHER = 'سایر موارد';

const DEFAULT_SCHOOL_LEVELS = [
  'پیش‌دبستانی',
  'دبستان',
  'متوسطه اول',
  'متوسطه دوم',
  'هنرستان',
] as const;

const DEMO_GRADES = ['دهم', 'یازدهم', 'دوازدهم'];

@Component({
  selector: 'gam-preregister',
  templateUrl: './preregister.html',
  styleUrl: './preregister.scss',
  imports: [FormsModule, NavbarComponent, FooterComponent],
})
export class PreregisterPage {
  private readonly theme = inject(SiteThemeService);
  readonly schoolLabel = computed(
    () => this.theme.config().schoolName || 'مدرسه',
  );
  readonly levels = signal<string[]>(['هنرستان', 'دبیرستان']);
  readonly hasStudyFields = signal(false);
  readonly schoolStudyFields = signal<string[]>([]);
  readonly showStudyFieldSection = computed(
    () => environment.siteProfile === 'demo' || this.hasStudyFields(),
  );

  readonly interestOptions = [
    'زبان انگلیسی',
    'کامپیوتر و فناوری',
    'هنر',
    'ورزش',
    'علوم و پژوهش',
    'رباتیک',
    'فعالیت‌های فرهنگی و اجتماعی',
  ];

  readonly expectationOptions = [
    'پیشرفت تحصیلی',
    'تقویت مهارت‌های فردی و اجتماعی',
    'آموزش زبان‌های خارجی',
    'آمادگی کنکور و موفقیت تحصیلی',
    'محیط تربیتی مناسب',
    'آموزش مهارت‌های کاربردی',
  ];

  readonly heardFromOptions = [
    'معرفی دوستان و آشنایان',
    'سایت مدرسه',
    'شبکه‌های اجتماعی',
    'تبلیغات',
    OTHER,
  ];

  readonly studyFields = [
    'ریاضی و فیزیک',
    'علوم تجربی',
    'ادبیات و علوم انسانی',
    'فنی و حرفه‌ای',
  ];

  readonly vocationalFields = [
    'کامپیوتر',
    'معماری',
    'گرافیک',
    'حسابداری',
    'تربیت بدنی',
    'طراحی و دوخت',
  ];

  readonly confidenceOptions = [
    'بله، انتخاب رشته برای من مشخص است.',
    'تا حدودی مطمئن هستم.',
    'هنوز در انتخاب رشته مردد هستم.',
    'نیاز به مشاوره و راهنمایی دارم.',
  ];

  readonly reasonOptions = [
    'علاقه شخصی',
    'استعداد و توانمندی',
    'بازار کار و آینده شغلی',
    'نظر خانواده',
    'درآمد و موقعیت اجتماعی',
  ];

  readonly careerKnowledgeOptions = [
    'بله',
    'خیر',
    'اطلاعات کمی دارم و نیاز به راهنمایی دارم.',
  ];

  readonly other = OTHER;

  private document = inject(DOCUMENT);

  constructor() {
    if (environment.siteProfile === 'school') {
      void this.loadSchoolFormOptions();
    }
  }

  gradesFor(level: string): string[] {
    if (environment.siteProfile === 'demo') return DEMO_GRADES;
    return gradesForSchoolLevel(level);
  }

  onRequestedLevelChange(level: string): void {
    this.form.requested_level = level;
    this.form.requested_grade = syncGradeWithLevel(
      level,
      this.form.requested_grade,
    );
  }

  private gradeAnswered(level: string, grade: string): boolean {
    if (environment.siteProfile === 'demo') return grade.trim().length > 0;
    return gradeMatchesLevel(level, grade);
  }

  studyFieldChoices(): string[] {
    if (environment.siteProfile === 'demo') return this.studyFields;
    return this.schoolStudyFields();
  }

  private async loadSchoolFormOptions(): Promise<void> {
    const { data } = await database
      .from('study_fields')
      .select('title, category')
      .eq('is_active', true);
    const rows = (data ?? []) as Array<{ title?: string; category?: string }>;
    const titles = [
      ...new Set(rows.map((r) => r.title?.trim()).filter(Boolean) as string[]),
    ];
    if (titles.length > 0) {
      this.hasStudyFields.set(true);
      this.schoolStudyFields.set(titles);
    }
    const levelSet = new Set<string>();
    if (rows.some((r) => r.category === 'vocational')) levelSet.add('هنرستان');
    if (rows.some((r) => r.category === 'high')) levelSet.add('متوسطه دوم');
    if (levelSet.size > 0) {
      this.levels.set([...levelSet]);
    } else {
      this.levels.set([...DEFAULT_SCHOOL_LEVELS]);
    }
  }

  submitting = signal(false);
  submitted = signal(false);
  error = signal<string | null>(null);
  consent = signal(false);

  /** multi-select answers live in sets so the chips can toggle */
  interests = signal<Set<string>>(new Set());
  expectations = signal<Set<string>>(new Set());
  fieldReasons = signal<Set<string>>(new Set());

  form = {
    student_name: '',
    national_id: '',
    birth_date: '',
    requested_level: '',
    requested_grade: '',

    current_school: '',
    current_grade: '',
    last_year_gpa: '',
    // the yes/no gates start unanswered so «خیر» is a deliberate choice
    special_school: null as boolean | null,
    special_school_note: '',

    father_name: '',
    father_phone: '',
    father_job: '',
    father_education: '',
    mother_name: '',
    mother_phone: '',
    mother_job: '',
    mother_education: '',

    primary_phone: '',
    emergency_phone: '',
    address: '',

    interests_other: '',

    needs_support: null as boolean | null,
    support_note: '',
    expectations_other: '',

    positive_traits: '',
    areas_to_improve: '',
    goal_from_gam: '',

    heard_from: '',
    heard_from_other: '',
    has_visited: null as boolean | null,

    study_field: '',
    vocational_field: '',
    field_confidence: '',
    university_field: '',
    dream_job: '',
    needs_counseling: null as boolean | null,
    field_reason_other: '',
    career_knowledge: '',
    future_notes: '',
  };

  toggle(set: ReturnType<typeof signal<Set<string>>>, value: string): void {
    const next = new Set(set());
    if (next.has(value)) {
      next.delete(value);
    } else {
      next.add(value);
    }
    set.set(next);
  }

  /**
   * Every question on the form has to be answered, so the checks are listed in
   * page order and the first unanswered one is what the visitor is sent to.
   * Follow-up questions only count while the answer that reveals them is picked.
   */
  private checks(): { id: string; label: string; answered: boolean }[] {
    const f = this.form;
    const filled = (value: string) => value.trim().length > 0;

    const base = [
      {
        id: 'pr-name',
        label: 'نام و نام خانوادگی دانش‌آموز',
        answered: filled(f.student_name),
      },
      {
        id: 'pr-nid',
        label: 'کد ملی دانش‌آموز',
        answered: filled(f.national_id),
      },
      { id: 'pr-birth', label: 'تاریخ تولد', answered: filled(f.birth_date) },
      {
        id: 'pr-level',
        label: 'مقطع تحصیلی مورد درخواست',
        answered: filled(f.requested_level),
      },
      {
        id: 'pr-grade',
        label: 'پایه تحصیلی مورد درخواست',
        answered: this.gradeAnswered(f.requested_level, f.requested_grade),
      },

      {
        id: 'pr-school',
        label: 'مدرسه محل تحصیل فعلی',
        answered: filled(f.current_school),
      },
      {
        id: 'pr-cgrade',
        label: 'پایه تحصیلی فعلی',
        answered: filled(f.current_grade),
      },
      {
        id: 'pr-gpa',
        label: 'معدل یا وضعیت تحصیلی سال گذشته',
        answered: filled(f.last_year_gpa),
      },
      {
        id: 'pr-special',
        label: 'تحصیل در مدارس خاص، نمونه یا تیزهوشان',
        answered: f.special_school !== null,
      },
      {
        id: 'pr-specialnote',
        label: 'توضیحات مدرسه خاص',
        answered: !f.special_school || filled(f.special_school_note),
      },

      {
        id: 'pr-fname',
        label: 'نام و نام خانوادگی پدر',
        answered: filled(f.father_name),
      },
      {
        id: 'pr-fphone',
        label: 'شماره تماس پدر',
        answered: filled(f.father_phone),
      },
      { id: 'pr-fjob', label: 'شغل پدر', answered: filled(f.father_job) },
      {
        id: 'pr-fedu',
        label: 'سطح تحصیلات پدر',
        answered: filled(f.father_education),
      },
      {
        id: 'pr-mname',
        label: 'نام و نام خانوادگی مادر',
        answered: filled(f.mother_name),
      },
      {
        id: 'pr-mphone',
        label: 'شماره تماس مادر',
        answered: filled(f.mother_phone),
      },
      { id: 'pr-mjob', label: 'شغل مادر', answered: filled(f.mother_job) },
      {
        id: 'pr-medu',
        label: 'سطح تحصیلات مادر',
        answered: filled(f.mother_education),
      },

      {
        id: 'pr-phone',
        label: 'شماره تماس اصلی جهت پیگیری',
        answered: filled(f.primary_phone),
      },
      {
        id: 'pr-ephone',
        label: 'شماره تماس اضطراری',
        answered: filled(f.emergency_phone),
      },
      {
        id: 'pr-address',
        label: 'آدرس محل سکونت',
        answered: filled(f.address),
      },

      {
        id: 'pr-interests',
        label: 'زمینه‌های علاقه‌مندی دانش‌آموز',
        answered: this.interests().size > 0,
      },

      {
        id: 'pr-support',
        label: 'نیاز به برنامه تقویتی یا آموزشی خاص',
        answered: f.needs_support !== null,
      },
      {
        id: 'pr-supportnote',
        label: 'توضیحات برنامه تقویتی',
        answered: !f.needs_support || filled(f.support_note),
      },
      {
        id: 'pr-expectations',
        label: 'مهم‌ترین انتظار شما از مدرسه',
        answered: this.expectations().size > 0,
      },

      {
        id: 'pr-traits',
        label: 'سه ویژگی مثبت دانش‌آموز',
        answered: filled(f.positive_traits),
      },
      {
        id: 'pr-improve',
        label: 'زمینه‌هایی که نیاز به تقویت دارد',
        answered: filled(f.areas_to_improve),
      },
      {
        id: 'pr-goal',
        label: `هدف شما از انتخاب ${this.schoolLabel()}`,
        answered: filled(f.goal_from_gam),
      },

      {
        id: 'pr-heard',
        label: `نحوه آشنایی با ${this.schoolLabel()}`,
        answered: filled(f.heard_from),
      },
      {
        id: 'pr-heardother',
        label: 'توضیح نحوه آشنایی',
        answered: f.heard_from !== OTHER || filled(f.heard_from_other),
      },
      {
        id: 'pr-visited',
        label: `بازدید از ${this.schoolLabel()}`,
        answered: f.has_visited !== null,
      },
    ];

    if (!this.showStudyFieldSection()) {
      return base;
    }

    return [
      ...base,
      {
        id: 'pr-studyfield',
        label: 'رشته تحصیلی مورد نظر دانش‌آموز',
        answered: filled(f.study_field),
      },
      {
        id: 'pr-vocfield',
        label: 'رشته فنی و حرفه‌ای',
        answered:
          f.study_field !== 'فنی و حرفه‌ای' || filled(f.vocational_field),
      },
      {
        id: 'pr-confidence',
        label: 'اطمینان از انتخاب رشته تحصیلی',
        answered: filled(f.field_confidence),
      },
      {
        id: 'pr-unifield',
        label: 'رشته یا حوزه تحصیلی مورد علاقه در دانشگاه',
        answered: filled(f.university_field),
      },
      {
        id: 'pr-job',
        label: 'شغل یا حوزه کاری مورد علاقه در آینده',
        answered: filled(f.dream_job),
      },
      {
        id: 'pr-counseling',
        label: 'نیاز به مشاوره برای انتخاب رشته و مسیر شغلی',
        answered: f.needs_counseling !== null,
      },
      {
        id: 'pr-reasons',
        label: 'مهم‌ترین دلیل انتخاب این رشته',
        answered: this.fieldReasons().size > 0,
      },
      {
        id: 'pr-career',
        label: 'اطلاعات درباره آینده شغلی رشته مورد نظر',
        answered: filled(f.career_knowledge),
      },
      {
        id: 'pr-future',
        label: 'توضیحات یا اهداف دانش‌آموز درباره آینده تحصیلی و شغلی',
        answered: filled(f.future_notes),
      },
    ];
  }

  /** send the visitor to the question they skipped */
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

    // follow-up answers only make sense when their gate question was answered yes
    const payload = {
      ...this.form,
      // the columns are NOT NULL; validation above guarantees a real answer
      special_school: !!this.form.special_school,
      needs_support: !!this.form.needs_support,
      has_visited: !!this.form.has_visited,
      needs_counseling: !!this.form.needs_counseling,
      interests: [...this.interests()],
      expectations: [...this.expectations()],
      field_reasons: [...this.fieldReasons()],
      special_school_note: this.form.special_school
        ? this.form.special_school_note
        : '',
      support_note: this.form.needs_support ? this.form.support_note : '',
      heard_from_other:
        this.form.heard_from === OTHER ? this.form.heard_from_other : '',
      vocational_field:
        this.form.study_field === 'فنی و حرفه‌ای'
          ? this.form.vocational_field
          : '',
    };

    const { error } = await database
      .from('student_preregistrations')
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
