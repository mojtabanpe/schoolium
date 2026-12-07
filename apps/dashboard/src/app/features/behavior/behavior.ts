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
import { BehaviorApi, type BehaviorKind, type BehaviorReport } from './behavior-api';
import { GamNumberInput } from '@schoolium/numerals-ui';
import { PersianCountPipe } from '@schoolium/numerals-ui';

@Component({
  selector: 'gam-behavior',
  imports: [FormsModule, SlicePipe, HlmInput, HlmButton, HlmLabel, GamDateInput, GamNumberInput, PersianCountPipe],
  templateUrl: './behavior.html',
})
export class Behavior implements OnInit {
  private readonly api = inject(BehaviorApi);
  private readonly database = inject(DatabaseService);
  protected readonly auth = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly success = signal<string | null>(null);
  protected readonly reports = signal<BehaviorReport[]>([]);
  protected readonly students = signal<Profile[]>([]);

  protected form = {
    studentId: '',
    kind: 'DISCIPLINARY' as BehaviorKind,
    title: '',
    body: '',
    severity: 1,
    occurredOn: new Date().toISOString().slice(0, 10),
  };

  protected readonly canFile = computed(
    () => this.auth.isSuperAdmin() || this.auth.hasPermission('manage_students'),
  );

  async ngOnInit() {
    try {
      this.reports.set(await this.api.list());
      if (this.canFile()) {
        const { data } = await this.database.client
          .from('profiles')
          .select('*')
          .eq('role', 'student')
          .order('full_name');
        this.students.set((data ?? []) as Profile[]);
      }
    } catch (error) {
      this.fail(error);
    } finally {
      this.loading.set(false);
    }
  }

  protected async create() {
    if (!this.form.studentId || !this.form.title.trim() || !this.form.body.trim()) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.create({ ...this.form, severity: Number(this.form.severity) });
      this.form = { ...this.form, title: '', body: '', severity: 1 };
      this.reports.set(await this.api.list());
      this.success.set('گزارش به‌صورت پیش‌نویس ثبت شد. تا زمانی که ارسال نکنید، خانواده آن را نمی‌بیند.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async share(report: BehaviorReport) {
    if (!window.confirm('پس از ارسال، گزارش قابل ویرایش یا حذف نیست. ارسال شود؟')) return;
    this.clearMessages();
    try {
      await this.api.share(report.id);
      this.reports.set(await this.api.list());
      this.success.set('گزارش برای خانواده ارسال شد.');
    } catch (error) {
      this.fail(error);
    }
  }

  protected async remove(report: BehaviorReport) {
    this.clearMessages();
    try {
      await this.api.remove(report.id);
      this.reports.set(await this.api.list());
    } catch (error) {
      this.fail(error);
    }
  }

  protected async acknowledge(report: BehaviorReport) {
    this.clearMessages();
    try {
      await this.api.acknowledge(report.id);
      this.reports.set(await this.api.list());
      this.success.set('رسید مشاهده ثبت شد.');
    } catch (error) {
      this.fail(error);
    }
  }

  protected kindLabel(kind: BehaviorKind) {
    return { DISCIPLINARY: 'انضباطی', ACADEMIC: 'آموزشی', WELLBEING: 'سلامت و رفاه' }[kind];
  }

  private clearMessages() {
    this.error.set(null);
    this.success.set(null);
  }
  private fail(error: unknown) {
    this.error.set(error instanceof Error ? error.message : 'خطا');
  }
}
