import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { HlmButton } from '@schoolium/button';
import type { SubmissionStatus, TeacherApplication } from '@schoolium/models';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import {
  SubmissionDetail,
  type DetailSection,
} from '../../shared/components/submission-detail/submission-detail';

export const STATUS_LABELS: Record<SubmissionStatus, string> = {
  new: 'جدید',
  reviewed: 'بررسی شده',
  accepted: 'تأیید شده',
  rejected: 'رد شده',
};

@Component({
  selector: 'gam-teacher-applications',
  imports: [HlmButton, SkeletonRows, SubmissionDetail],
  templateUrl: './teacher-applications.html',
})
export class TeacherApplications implements OnInit {
  private readonly database = inject(DatabaseService);

  protected readonly loading = signal(true);
  protected readonly items = signal<TeacherApplication[]>([]);
  protected readonly selected = signal<TeacherApplication | null>(null);
  protected readonly deleting = signal<TeacherApplication | null>(null);
  protected readonly busy = signal(false);

  protected readonly statuses: SubmissionStatus[] = [
    'new',
    'reviewed',
    'accepted',
    'rejected',
  ];
  protected readonly statusLabels = STATUS_LABELS;

  async ngOnInit() {
    await this.load();
  }

  private async load() {
    this.loading.set(true);
    const { data } = await this.database.client
      .from('teacher_applications')
      .select('*')
      .order('created_at', { ascending: false });
    this.items.set((data ?? []) as TeacherApplication[]);
    this.loading.set(false);
  }

  protected async setStatus(a: TeacherApplication, status: string) {
    await this.database.client
      .from('teacher_applications')
      .update({ status })
      .eq('id', a.id);
    await this.load();
  }

  protected confirmDelete(a: TeacherApplication) {
    this.deleting.set(a);
  }

  protected async doDelete() {
    const a = this.deleting();
    if (!a) return;
    this.busy.set(true);
    await this.database.client
      .from('teacher_applications')
      .delete()
      .eq('id', a.id);
    this.busy.set(false);
    this.deleting.set(null);
    await this.load();
  }

  /** the selected row laid out for the read-only detail modal */
  protected readonly detailSections = computed<DetailSection[]>(() => {
    const a = this.selected();
    if (!a) return [];
    const yesNo = (v: boolean) => (v ? 'بله' : 'خیر');
    return [
      {
        title: 'اطلاعات فردی',
        rows: [
          { label: 'نام و نام خانوادگی', value: a.full_name },
          { label: 'نام پدر', value: a.father_name },
          { label: 'کد ملی', value: a.national_id },
          { label: 'تاریخ تولد', value: a.birth_date },
          { label: 'جنسیت', value: a.gender },
          { label: 'وضعیت تأهل', value: a.marital_status },
          { label: 'شماره همراه', value: a.phone },
          { label: 'تماس اضطراری', value: a.emergency_phone },
          { label: 'شهر محل سکونت', value: a.city },
          { label: 'آدرس', value: a.address },
        ],
      },
      {
        title: 'اطلاعات تحصیلی',
        rows: [
          { label: 'آخرین مدرک', value: a.degree },
          { label: 'رشته تحصیلی', value: a.field_of_study },
          { label: 'گرایش', value: a.specialization },
          { label: 'دانشگاه', value: a.university },
          { label: 'سال فارغ‌التحصیلی', value: a.graduation_year },
          { label: 'معدل', value: a.gpa },
        ],
      },
      {
        title: 'زمینه همکاری',
        rows: [
          {
            label: 'بخش مورد تقاضا',
            value: a.desired_role_other
              ? `${a.desired_role} — ${a.desired_role_other}`
              : a.desired_role,
          },
          { label: 'درس / حوزه تخصصی', value: a.teachable_subjects },
          { label: 'پایه‌های قابل تدریس', value: a.teachable_grades },
        ],
      },
      {
        title: 'سوابق کاری و تدریس',
        rows: [
          { label: 'سابقه تدریس', value: yesNo(a.has_experience) },
          { label: 'سال‌های سابقه', value: a.years_experience },
          { label: 'آخرین محل فعالیت', value: a.last_workplace },
          { label: 'مقاطع پیشین', value: a.previous_levels },
        ],
      },
      {
        title: 'مهارت‌ها و توانمندی‌ها',
        rows: [
          { label: 'دوره‌ها و مدارک', value: a.courses },
          { label: 'مهارت‌های جانبی', value: a.extra_skills },
        ],
      },
      {
        title: 'نگرش آموزشی',
        rows: [
          { label: 'ویژگی‌های معلم موفق', value: a.successful_teacher_traits },
          { label: 'روش ایجاد انگیزه', value: a.motivation_method },
          { label: 'دلیل علاقه به همکاری', value: a.why_gam },
        ],
      },
    ];
  });
}
