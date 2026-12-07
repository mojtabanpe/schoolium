import { SlicePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmButton } from '@schoolium/button';
import { HlmInput } from '@schoolium/input';
import { HlmLabel } from '@schoolium/label';
import { AuthService } from '../../core/services/auth';
import {
  CounselingApi,
  type Appointment,
  type AppointmentStatus,
  type AvailabilitySlot,
  type Counselor,
  type OpenSlot,
  type Thread,
} from './counseling-api';
import { GamNumberInput } from '@schoolium/numerals-ui';
import { PersianCountPipe } from '@schoolium/numerals-ui';

const WEEKDAYS = [
  { value: 6, label: 'شنبه' },
  { value: 0, label: 'یکشنبه' },
  { value: 1, label: 'دوشنبه' },
  { value: 2, label: 'سه‌شنبه' },
  { value: 3, label: 'چهارشنبه' },
  { value: 4, label: 'پنجشنبه' },
];

@Component({
  selector: 'gam-counseling',
  imports: [FormsModule, SlicePipe, HlmInput, HlmButton, HlmLabel, GamNumberInput, PersianCountPipe],
  templateUrl: './counseling.html',
})
export class Counseling implements OnInit {
  private readonly api = inject(CounselingApi);
  protected readonly auth = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly success = signal<string | null>(null);

  protected readonly weekdays = WEEKDAYS;
  protected readonly counselors = signal<Counselor[]>([]);
  protected readonly availability = signal<AvailabilitySlot[]>([]);
  protected readonly openSlots = signal<OpenSlot[]>([]);
  protected readonly appointments = signal<Appointment[]>([]);
  protected readonly threads = signal<Thread[]>([]);
  protected readonly openThread = signal<Thread | null>(null);

  protected readonly section = signal<'appointments' | 'threads' | 'availability'>('appointments');
  protected selectedCounselorId = '';
  protected bookingTopic = '';
  protected replyBody = '';
  protected newThread = { counselorId: '', subject: '', body: '' };
  protected slotDraft = { weekday: 6, startTime: '09:00', endTime: '11:00', slotMinutes: 30 };
  protected availabilityDraft: AvailabilitySlot[] = [];

  protected readonly isCounselor = computed(() => this.auth.hasPermission('manage_counseling'));

  async ngOnInit() {
    try {
      await this.reload();
      if (this.isCounselor()) this.availabilityDraft = await this.api.availability(this.auth._profile()?.id);
    } catch (error) {
      this.fail(error);
    } finally {
      this.loading.set(false);
    }
  }

  private async reload() {
    const [counselors, appointments, threads] = await Promise.all([
      this.api.counselors(),
      this.api.appointments(),
      this.api.threads(),
    ]);
    this.counselors.set(counselors);
    this.appointments.set(appointments);
    this.threads.set(threads);
  }

  protected async show(section: 'appointments' | 'threads' | 'availability') {
    this.section.set(section);
    this.clearMessages();
  }

  protected async pickCounselor(counselorId: string) {
    this.selectedCounselorId = counselorId;
    this.clearMessages();
    if (!counselorId) return this.openSlots.set([]);
    try {
      this.openSlots.set(await this.api.slots(counselorId));
    } catch (error) {
      this.fail(error);
    }
  }

  protected async book(slot: OpenSlot) {
    const studentId = this.auth.isStudent()
      ? (this.auth._profile()?.id ?? '')
      : (this.auth._profile()?.children?.[0]?.id ?? this.appointments()[0]?.studentId ?? '');
    if (!studentId) {
      // A parent with no prior appointment has no child list here; the API is the
      // authority on which children they may book for, so ask it by trying.
      this.error.set('برای رزرو، دانش‌آموز مشخص نیست. از طریق پروفایل فرزند اقدام کنید.');
      return;
    }
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.book({
        counselorId: this.selectedCounselorId,
        studentId,
        startsAt: slot.startsAt,
        topic: this.bookingTopic || undefined,
      });
      this.bookingTopic = '';
      await this.pickCounselor(this.selectedCounselorId);
      this.appointments.set(await this.api.appointments());
      this.success.set('درخواست نوبت ثبت شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async setStatus(appointment: Appointment, status: AppointmentStatus) {
    this.clearMessages();
    try {
      await this.api.updateAppointment(appointment.id, { status });
      this.appointments.set(await this.api.appointments());
    } catch (error) {
      this.fail(error);
    }
  }

  protected async saveNote(appointment: Appointment, privateNote: string) {
    this.clearMessages();
    try {
      await this.api.updateAppointment(appointment.id, { status: appointment.status, privateNote });
      this.appointments.set(await this.api.appointments());
      this.success.set('یادداشت محرمانه ذخیره شد.');
    } catch (error) {
      this.fail(error);
    }
  }

  protected async open(threadId: string) {
    this.clearMessages();
    try {
      this.openThread.set(await this.api.thread(threadId));
    } catch (error) {
      this.fail(error);
    }
  }

  protected async send() {
    const thread = this.openThread();
    if (!thread || !this.replyBody.trim()) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.reply(thread.id, this.replyBody);
      this.replyBody = '';
      await this.open(thread.id);
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async startThread() {
    if (!this.newThread.counselorId || !this.newThread.subject.trim() || !this.newThread.body.trim()) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.openThread({
        counselorId: this.newThread.counselorId,
        studentId: this.auth._profile()?.id ?? '',
        subject: this.newThread.subject,
        body: this.newThread.body,
      });
      this.newThread = { counselorId: '', subject: '', body: '' };
      this.threads.set(await this.api.threads());
      this.success.set('گفت‌وگو آغاز شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async close(threadId: string) {
    this.clearMessages();
    try {
      await this.api.closeThread(threadId);
      this.threads.set(await this.api.threads());
      this.openThread.set(null);
    } catch (error) {
      this.fail(error);
    }
  }

  protected addSlot() {
    this.availabilityDraft = [
      ...this.availabilityDraft,
      {
        id: '',
        counselorId: this.auth._profile()?.id ?? '',
        weekday: this.slotDraft.weekday,
        startMinute: this.minute(this.slotDraft.startTime),
        endMinute: this.minute(this.slotDraft.endTime),
        slotMinutes: Number(this.slotDraft.slotMinutes),
      },
    ];
  }
  protected removeSlot(index: number) {
    this.availabilityDraft = this.availabilityDraft.filter((_, i) => i !== index);
  }
  protected async saveAvailability() {
    this.saving.set(true);
    this.clearMessages();
    try {
      this.availabilityDraft = await this.api.replaceAvailability(
        this.availabilityDraft.map(({ weekday, startMinute, endMinute, slotMinutes }) => ({
          weekday,
          startMinute,
          endMinute,
          slotMinutes,
        })),
      );
      this.success.set('برنامه مشاوره ذخیره شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected weekdayLabel(value: number) {
    return WEEKDAYS.find((day) => day.value === value)?.label ?? String(value);
  }
  protected statusLabel(status: AppointmentStatus) {
    return {
      REQUESTED: 'در انتظار تأیید',
      CONFIRMED: 'تأیید شده',
      CANCELLED: 'لغو شده',
      COMPLETED: 'برگزار شد',
      NO_SHOW: 'عدم حضور',
    }[status];
  }
  protected time(minutes: number) {
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  }
  private minute(value: string) {
    const [hour, minute] = value.split(':').map(Number);
    return hour * 60 + minute;
  }
  private clearMessages() {
    this.error.set(null);
    this.success.set(null);
  }
  private fail(error: unknown) {
    this.error.set(error instanceof Error ? error.message : 'خطا');
  }
}
