import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { HlmButton } from '@schoolium/button';
import type { StudentPreregistration, SubmissionStatus } from '@schoolium/models';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import {
  SubmissionDetail,
  type DetailSection,
} from '../../shared/components/submission-detail/submission-detail';
import { STATUS_LABELS } from '../teacher-applications/teacher-applications';

@Component({
  selector: 'gam-preregistrations',
  imports: [HlmButton, SkeletonRows, SubmissionDetail],
  templateUrl: './preregistrations.html',
})
export class Preregistrations implements OnInit {
  private readonly database = inject(DatabaseService);

  protected readonly loading = signal(true);
  protected readonly items = signal<StudentPreregistration[]>([]);
  protected readonly selected = signal<StudentPreregistration | null>(null);
  protected readonly deleting = signal<StudentPreregistration | null>(null);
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
      .from('student_preregistrations')
      .select('*')
      .order('created_at', { ascending: false });
    this.items.set((data ?? []) as StudentPreregistration[]);
    this.loading.set(false);
  }

  protected async setStatus(p: StudentPreregistration, status: string) {
    await this.database.client
      .from('student_preregistrations')
      .update({ status })
      .eq('id', p.id);
    await this.load();
  }

  protected confirmDelete(p: StudentPreregistration) {
    this.deleting.set(p);
  }

  protected async doDelete() {
    const p = this.deleting();
    if (!p) return;
    this.busy.set(true);
    await this.database.client
      .from('student_preregistrations')
      .delete()
      .eq('id', p.id);
    this.busy.set(false);
    this.deleting.set(null);
    await this.load();
  }

  /** the selected row laid out for the read-only detail modal */
  protected readonly detailSections = computed<DetailSection[]>(() => {
    const p = this.selected();
    if (!p) return [];
    const yesNo = (v: boolean) => (v ? 'بله' : 'خیر');
    // an "other" free-text answer is appended to the chosen options
    const list = (values: string[], other: string) =>
      [...values, other].filter(Boolean).join('، ');

    return [
      {
        title: 'اطلاعات دانش‌آموز',
        rows: [
          { label: 'نام و نام خانوادگی', value: p.student_name },
          { label: 'کد ملی', value: p.national_id },
          { label: 'تاریخ تولد', value: p.birth_date },
          { label: 'مقطع درخواستی', value: p.requested_level },
          { label: 'پایه درخواستی', value: p.requested_grade },
        ],
      },
      {
        title: 'سوابق تحصیلی',
        rows: [
          { label: 'مدرسه فعلی', value: p.current_school },
          { label: 'پایه فعلی', value: p.current_grade },
          { label: 'معدل سال گذشته', value: p.last_year_gpa },
          { label: 'مدارس خاص / نمونه / تیزهوشان', value: yesNo(p.special_school) },
          { label: 'توضیحات', value: p.special_school_note },
        ],
      },
      {
        title: 'اطلاعات والدین',
        rows: [
          { label: 'نام پدر', value: p.father_name },
          { label: 'تماس پدر', value: p.father_phone },
          { label: 'شغل پدر', value: p.father_job },
          { label: 'تحصیلات پدر', value: p.father_education },
          { label: 'نام مادر', value: p.mother_name },
          { label: 'تماس مادر', value: p.mother_phone },
          { label: 'شغل مادر', value: p.mother_job },
          { label: 'تحصیلات مادر', value: p.mother_education },
        ],
      },
      {
        title: 'تماس و محل سکونت',
        rows: [
          { label: 'تماس اصلی', value: p.primary_phone },
          { label: 'تماس اضطراری', value: p.emergency_phone },
          { label: 'آدرس', value: p.address },
        ],
      },
      {
        title: 'علایق و توانمندی‌ها',
        rows: [
          {
            label: 'زمینه‌های علاقه‌مندی',
            value: list(p.interests, p.interests_other),
          },
        ],
      },
      {
        title: 'وضعیت آموزشی و تربیتی',
        rows: [
          { label: 'نیاز به برنامه تقویتی', value: yesNo(p.needs_support) },
          { label: 'توضیحات', value: p.support_note },
          {
            label: 'انتظارات از مدرسه',
            value: list(p.expectations, p.expectations_other),
          },
        ],
      },
      {
        title: 'شناخت بهتر دانش‌آموز',
        rows: [
          { label: 'ویژگی‌های مثبت', value: p.positive_traits },
          { label: 'زمینه‌های نیازمند تقویت', value: p.areas_to_improve },
          { label: 'هدف از انتخاب مدرسه', value: p.goal_from_gam },
        ],
      },
      {
        title: 'اطلاعات تکمیلی',
        rows: [
          {
            label: 'نحوه آشنایی',
            value: p.heard_from_other
              ? `${p.heard_from} — ${p.heard_from_other}`
              : p.heard_from,
          },
          { label: 'بازدید قبلی از مجتمع', value: yesNo(p.has_visited) },
        ],
      },
      {
        title: 'رشته تحصیلی و آینده شغلی',
        rows: [
          {
            label: 'رشته مورد نظر',
            value: p.vocational_field
              ? `${p.study_field} — ${p.vocational_field}`
              : p.study_field,
          },
          { label: 'اطمینان از انتخاب رشته', value: p.field_confidence },
          { label: 'رشته مورد علاقه در دانشگاه', value: p.university_field },
          { label: 'شغل مورد علاقه', value: p.dream_job },
          { label: 'نیاز به مشاوره', value: yesNo(p.needs_counseling) },
          {
            label: 'دلیل انتخاب رشته',
            value: list(p.field_reasons, p.field_reason_other),
          },
          { label: 'آگاهی از آینده شغلی رشته', value: p.career_knowledge },
          { label: 'توضیحات و اهداف', value: p.future_notes },
        ],
      },
    ];
  });
}
