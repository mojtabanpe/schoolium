import { SlicePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { GamDateInput } from '@schoolium/date-input';
import { HlmButton } from '@schoolium/button';
import { HlmInput } from '@schoolium/input';
import { HlmLabel } from '@schoolium/label';
import { AuthService } from '../../core/services/auth';
import {
  WelfareApi,
  type Activity,
  type ActivityDetail,
  type ActivityKind,
  type BuffetMenu,
  type BuffetOrder,
  type ConsentForm,
} from './welfare-api';
import { formatMoney } from '@schoolium/numerals';
import { GamNumberInput } from '@schoolium/numerals-ui';
import { PersianCountPipe } from '@schoolium/numerals-ui';

@Component({
  selector: 'gam-welfare',
  imports: [FormsModule, SlicePipe, HlmInput, HlmButton, HlmLabel, GamDateInput, GamNumberInput, PersianCountPipe],
  templateUrl: './welfare.html',
})
export class Welfare implements OnInit {
  private readonly api = inject(WelfareApi);
  protected readonly auth = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly success = signal<string | null>(null);

  protected readonly activities = signal<Activity[]>([]);
  protected readonly detail = signal<ActivityDetail | null>(null);
  protected readonly consents = signal<ConsentForm[]>([]);
  protected readonly menus = signal<BuffetMenu[]>([]);
  protected readonly orders = signal<BuffetOrder[]>([]);
  protected readonly section = signal<'activities' | 'consents' | 'buffet'>('activities');

  protected activityForm = {
    kind: 'TRIP' as ActivityKind,
    title: '',
    location: '',
    startsAt: '',
    capacity: 20,
    fee: 0,
    requiresConsent: true,
  };
  protected menuForm = {
    serveOn: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
    orderCutoffAt: new Date().toISOString().slice(0, 16),
    items: [{ id: 'item1', name: '', price: 0 }],
    isPublished: true,
  };
  protected signature = '';

  protected readonly canManage = computed(
    () => this.auth.isSuperAdmin() || this.auth.hasPermission('manage_welfare'),
  );

  async ngOnInit() {
    try {
      const [activities, consents, menus, orders] = await Promise.all([
        this.api.activities(),
        this.api.consents(),
        this.api.menus(),
        this.api.orders(),
      ]);
      this.activities.set(activities);
      this.consents.set(consents);
      this.menus.set(menus);
      this.orders.set(orders);
    } catch (error) {
      this.fail(error);
    } finally {
      this.loading.set(false);
    }
  }

  protected show(section: 'activities' | 'consents' | 'buffet') {
    this.section.set(section);
    this.clearMessages();
  }

  protected async open(id: string) {
    this.clearMessages();
    try {
      this.detail.set(await this.api.activity(id));
    } catch (error) {
      this.fail(error);
    }
  }

  protected async createActivity() {
    if (!this.activityForm.title.trim() || !this.activityForm.startsAt) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.createActivity({
        ...this.activityForm,
        startsAt: new Date(this.activityForm.startsAt).toISOString(),
        capacity: Number(this.activityForm.capacity),
        fee: Number(this.activityForm.fee) || undefined,
        location: this.activityForm.location || undefined,
      });
      this.activityForm = { ...this.activityForm, title: '', location: '', startsAt: '' };
      this.activities.set(await this.api.activities());
      this.success.set('برنامه ساخته شد. برای دیده‌شدن، آن را منتشر کنید.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async publish(id: string) {
    this.clearMessages();
    try {
      await this.api.publish(id);
      this.activities.set(await this.api.activities());
    } catch (error) {
      this.fail(error);
    }
  }

  protected async enroll(activityId: string) {
    const studentId = this.auth._profile()?.id ?? '';
    this.saving.set(true);
    this.clearMessages();
    try {
      const enrollment = await this.api.enroll(activityId, studentId);
      this.success.set(
        enrollment.status === 'WAITLISTED'
          ? `ظرفیت تکمیل بود؛ در فهرست انتظار با نوبت ${enrollment.position} ثبت شدید.`
          : 'ثبت‌نام شما قطعی شد.',
      );
      await this.open(activityId);
      this.activities.set(await this.api.activities());
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async cancelEnrollment(id: string, activityId: string) {
    this.clearMessages();
    try {
      await this.api.cancelEnrollment(id);
      await this.open(activityId);
      this.activities.set(await this.api.activities());
    } catch (error) {
      this.fail(error);
    }
  }

  protected async decide(form: ConsentForm, status: 'GRANTED' | 'DECLINED') {
    if (!this.signature.trim()) {
      this.error.set('برای امضا، نام خود را وارد کنید.');
      return;
    }
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.decideConsent(form.id, { status, signedName: this.signature });
      this.signature = '';
      this.consents.set(await this.api.consents());
      this.success.set('رضایت‌نامه ثبت شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected addMenuItem() {
    this.menuForm.items = [
      ...this.menuForm.items,
      { id: `item${this.menuForm.items.length + 1}`, name: '', price: 0 },
    ];
  }

  protected async saveMenu() {
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.saveMenu({
        serveOn: this.menuForm.serveOn,
        orderCutoffAt: new Date(this.menuForm.orderCutoffAt).toISOString(),
        items: this.menuForm.items
          .filter((item) => item.name.trim())
          .map((item) => ({ ...item, price: Number(item.price) })),
        isPublished: this.menuForm.isPublished,
      });
      this.menus.set(await this.api.menus());
      this.success.set('منو ذخیره شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async order(menu: BuffetMenu, itemId: string) {
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.order(menu.id, {
        studentId: this.auth._profile()?.id ?? '',
        itemId,
        quantity: 1,
      });
      this.orders.set(await this.api.orders());
      this.success.set('سفارش ثبت شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async cancelOrder(id: string) {
    this.clearMessages();
    try {
      await this.api.cancelOrder(id);
      this.orders.set(await this.api.orders());
    } catch (error) {
      this.fail(error);
    }
  }

  protected kindLabel(kind: ActivityKind) {
    return { COMPETITION: 'مسابقه', TRIP: 'اردو', CLASS: 'کلاس فوق‌برنامه' }[kind];
  }
  protected statusLabel(status: ConsentForm['status']) {
    return { PENDING: 'در انتظار امضا', GRANTED: 'موافقت شد', DECLINED: 'مخالفت شد' }[status];
  }
  protected enrollmentLabel(status: 'ENROLLED' | 'WAITLISTED' | 'CANCELLED') {
    return { ENROLLED: 'ثبت‌نام قطعی', WAITLISTED: 'فهرست انتظار', CANCELLED: 'لغو شده' }[status];
  }
  protected money(value: number | string | null) {
    return formatMoney(value, { currency: null });
  }
  protected cutoffPassed(menu: BuffetMenu) {
    return new Date(menu.orderCutoffAt).getTime() < Date.now();
  }

  private clearMessages() {
    this.error.set(null);
    this.success.set(null);
  }
  private fail(error: unknown) {
    this.error.set(error instanceof Error ? error.message : 'خطا');
  }
}
