import { SlicePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { GamDateInput } from '@schoolium/date-input';
import { HlmButton } from '@schoolium/button';
import { HlmInput } from '@schoolium/input';
import { HlmLabel } from '@schoolium/label';
import type { Profile } from '@schoolium/models';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';
import {
  StudentFileApi,
  type EnrollmentEventKind,
  type StudentFile as StudentFileData,
  type StudentProfile,
} from './student-file-api';
import { formatMoney } from '@schoolium/numerals';
import { PersianCountPipe, PersianDigitsPipe, PersianNumberPipe, PersianPercentPipe } from '@schoolium/numerals-ui';
import { ParentsApi, RELATION_LABELS, type ParentRelation, type StudentParent } from '../parents/parents-api';

const EMPTY_PROFILE: StudentProfile = {
  nationalId: null, birthDate: null, birthPlace: null, address: null, postalCode: null,
  fatherName: null, fatherPhone: null, fatherJob: null,
  motherName: null, motherPhone: null, motherJob: null,
  emergencyContactName: null, emergencyContactPhone: null, emergencyRelation: null,
  bloodType: null, allergies: null, chronicConditions: null, medications: null,
  healthNote: null, insuranceNumber: null,
};

@Component({
  selector: 'gam-student-file',
  imports: [
    FormsModule, SlicePipe, HlmInput, HlmButton, HlmLabel, GamDateInput,
    PersianCountPipe, PersianDigitsPipe, PersianNumberPipe, PersianPercentPipe,
  ],
  templateUrl: './student-file.html',
})
export class StudentFile implements OnInit {
  private readonly api = inject(StudentFileApi);
  private readonly parentsApi = inject(ParentsApi);
  private readonly database = inject(DatabaseService);
  protected readonly auth = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly success = signal<string | null>(null);
  protected readonly file = signal<StudentFileData | null>(null);
  protected readonly students = signal<Profile[]>([]);

  protected selectedStudentId = '';
  /** A parent's children, for the file picker. */
  protected readonly children = computed(() => (this.auth.isParent() ? this.auth._profile()?.children ?? [] : []));
  protected profileForm: StudentProfile = { ...EMPTY_PROFILE };
  protected eventForm = {
    kind: 'ENROLLED' as EnrollmentEventKind,
    occurredOn: new Date().toISOString().slice(0, 10),
    academicYear: '',
    otherSchool: '',
    note: '',
  };

  /** P11-2. The family accounts linked to this student — office only. */
  protected readonly parents = signal<StudentParent[]>([]);
  protected readonly relationLabels = RELATION_LABELS;
  protected parentForm = { relation: 'father' as ParentRelation, fullName: '', mobile: '', job: '', parentNationalId: '' };
  protected readonly parentBusy = signal(false);
  protected readonly parentError = signal<string | null>(null);
  /** The new account's credentials, shown once after «افزودن». */
  protected readonly parentCreated = signal<{ fullName: string; mobile: string; username: string; password?: string; linked: boolean } | null>(null);
  protected readonly unlinking = signal<StudentParent | null>(null);

  protected readonly canEdit = computed(
    () => this.auth.isSuperAdmin() || this.auth.hasPermission('manage_students'),
  );

  async ngOnInit() {
    try {
      if (this.canEdit()) {
        const { data } = await this.database.client
          .from('profiles')
          .select('*')
          .eq('role', 'student')
          .order('full_name');
        this.students.set((data ?? []) as Profile[]);
      } else if (this.auth.isStudent()) {
        this.selectedStudentId = this.auth._profile()?.id ?? '';
        await this.load();
      } else if (this.auth.isParent()) {
        // a parent reads a child's file; `/users/me` lists the children
        this.selectedStudentId = this.children()[0]?.id ?? '';
        await this.load();
      }
    } catch (error) {
      this.fail(error);
    } finally {
      this.loading.set(false);
    }
  }

  protected async load() {
    if (!this.selectedStudentId) return;
    this.clearMessages();
    try {
      const [file] = await Promise.all([this.api.file(this.selectedStudentId), this.loadParents()]);
      this.file.set(file);
      this.profileForm = { ...EMPTY_PROFILE, ...(file.profile ?? {}) };
      if (this.profileForm.birthDate) this.profileForm.birthDate = this.profileForm.birthDate.slice(0, 10);
    } catch (error) {
      this.fail(error);
    }
  }

  private async loadParents() {
    this.parentCreated.set(null);
    this.parentError.set(null);
    this.parents.set(this.canEdit() && this.selectedStudentId ? await this.parentsApi.ofStudent(this.selectedStudentId) : []);
  }

  protected async addParent() {
    this.parentBusy.set(true);
    this.parentError.set(null);
    this.parentCreated.set(null);
    try {
      const result = await this.parentsApi.add(this.selectedStudentId, {
        relation: this.parentForm.relation,
        fullName: this.parentForm.fullName,
        mobile: this.parentForm.mobile,
        job: this.parentForm.job || undefined,
        parentNationalId: this.parentForm.parentNationalId,
      });
      this.parents.set(await this.parentsApi.ofStudent(this.selectedStudentId));
      this.parentCreated.set({
        fullName: result.fullName ?? this.parentForm.fullName,
        mobile: result.mobile ?? this.parentForm.mobile,
        username: result.username ?? this.parentForm.parentNationalId,
        password: result.password,
        linked: !result.password,
      });
      this.parentForm = { relation: 'father', fullName: '', mobile: '', job: '', parentNationalId: '' };
      // The father/mother fields of the file were just written by the API too.
      const file = await this.api.file(this.selectedStudentId);
      this.file.set(file);
      this.profileForm = { ...EMPTY_PROFILE, ...(file.profile ?? {}) };
      if (this.profileForm.birthDate) this.profileForm.birthDate = this.profileForm.birthDate.slice(0, 10);
    } catch (error) {
      this.parentError.set(error instanceof Error ? error.message : 'خطا');
    } finally {
      this.parentBusy.set(false);
    }
  }

  protected async doUnlink() {
    const parent = this.unlinking();
    if (!parent) return;
    this.parentBusy.set(true);
    this.parentError.set(null);
    try {
      await this.parentsApi.unlink(this.selectedStudentId, parent.parentId);
      this.unlinking.set(null);
      this.parents.set(await this.parentsApi.ofStudent(this.selectedStudentId));
    } catch (error) {
      this.parentError.set(error instanceof Error ? error.message : 'خطا');
      this.unlinking.set(null);
    } finally {
      this.parentBusy.set(false);
    }
  }

  protected async saveProfile() {
    this.saving.set(true);
    this.clearMessages();
    try {
      // Only the filled fields are sent; a blank box means "unchanged", not "erase".
      const body = Object.fromEntries(
        Object.entries(this.profileForm).filter(([, value]) => value !== null && value !== ''),
      );
      await this.api.saveProfile(this.selectedStudentId, body);
      await this.load();
      this.success.set('پرونده ذخیره شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async addEvent() {
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.addEvent(this.selectedStudentId, {
        kind: this.eventForm.kind,
        occurredOn: this.eventForm.occurredOn,
        academicYear: this.eventForm.academicYear || undefined,
        otherSchool: this.eventForm.otherSchool || undefined,
        note: this.eventForm.note || undefined,
      });
      this.eventForm = { ...this.eventForm, otherSchool: '', note: '' };
      await this.load();
      this.success.set('رویداد به سوابق افزوده شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected eventLabel(kind: EnrollmentEventKind) {
    return {
      ENROLLED: 'ثبت‌نام',
      TRANSFERRED_IN: 'انتقال به این مدرسه',
      TRANSFERRED_OUT: 'انتقال به مدرسه دیگر',
      PROMOTED: 'ارتقا به پایه بعد',
      GRADUATED: 'فارغ‌التحصیلی',
      WITHDRAWN: 'ترک تحصیل',
    }[kind];
  }
  protected money(value: number) {
    return formatMoney(value, { currency: null });
  }

  private clearMessages() {
    this.error.set(null);
    this.success.set(null);
  }
  private fail(error: unknown) {
    this.error.set(error instanceof Error ? error.message : 'خطا');
  }
}
