import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { BillingItemDto, BillingPaymentDto, BillingSubscriptionDto } from './billing.dto';

/** How long one passphrase unlock stays valid before the client must re-enter it. */
const UNLOCK_TTL_MS = 60 * 60 * 1000;

/** `read` sees the figures; `write` may also edit them. Two different passphrases. */
export type BillingScope = 'read' | 'write';

export interface BillingOverview {
  items: BillingItemView[];
  payments: BillingPaymentView[];
  subscription: BillingSubscriptionView | null;
  summary: {
    total: number;
    paid: number;
    balance: number;
    overdueCount: number;
    supportTotal: number;
    unitemizedSupport: number;
  };
}

interface BillingItemView {
  id: string;
  title: string;
  description: string | null;
  kind: string;
  amount: number;
  dueDate: string | null;
  status: string;
  /** Sum of the payments booked against this line — a line can be part-paid. */
  paid: number;
}

interface BillingPaymentView {
  id: string;
  itemId: string | null;
  itemTitle: string | null;
  amount: number;
  paidAt: string;
  method: string | null;
  reference: string | null;
  note: string | null;
}

interface BillingSubscriptionView {
  title: string;
  amount: number;
  periodMonths: number;
  nextDueDate: string | null;
  note: string | null;
  isActive: boolean;
}

@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /** With neither passphrase set the section is disabled rather than left open. */
  isConfigured(): boolean {
    return !!this.readPassphrase() || !!this.writePassphrase();
  }

  /**
   * Trades a passphrase for a short-lived scoped token. The token is a signed expiry,
   * not a database row: there is nothing per-user to revoke, so storing sessions would
   * buy nothing.
   *
   * The write passphrase is checked first, so setting both to the same value degrades to
   * "one password, full access" instead of silently locking editing out.
   */
  unlock(password: string): {
    token: string;
    expiresAt: string;
    scope: BillingScope;
  } {
    const write = this.writePassphrase();
    const read = this.readPassphrase();
    if (!write && !read) throw new UnauthorizedException('این بخش فعال نیست');

    const scope: BillingScope | null = write && equals(password, write)
      ? 'write'
      : read && equals(password, read)
        ? 'read'
        : null;
    if (!scope) throw new UnauthorizedException('رمز عبور نادرست است');

    const expiresAt = Date.now() + UNLOCK_TTL_MS;
    return {
      token: `${expiresAt}.${scope}.${this.sign(expiresAt, scope)}`,
      expiresAt: new Date(expiresAt).toISOString(),
      scope,
    };
  }

  /** The scope a token carries, or null if it is absent, expired or forged. */
  tokenScope(token: string | undefined): BillingScope | null {
    if (!token || !this.isConfigured()) return null;
    const [rawExpiry, scope, signature] = token.split('.');
    const expiresAt = Number(rawExpiry);
    if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return null;
    if (scope !== 'read' && scope !== 'write') return null;
    return equals(signature ?? '', this.sign(expiresAt, scope)) ? scope : null;
  }

  async overview(): Promise<BillingOverview> {
    const [items, payments, subscription] = await Promise.all([
      this.prisma.billingItem.findMany({
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.billingPayment.findMany({
        orderBy: { paidAt: 'desc' },
        include: { item: { select: { title: true } } },
      }),
      this.prisma.billingSubscription.findUnique({
        where: { id: 'default' },
      }),
    ]);

    const paidByItem = new Map<string, number>();
    for (const payment of payments) {
      if (!payment.itemId) continue;
      paidByItem.set(
        payment.itemId,
        (paidByItem.get(payment.itemId) ?? 0) + toNumber(payment.amount),
      );
    }

    const today = new Date().toISOString().slice(0, 10);
    const live = items.filter((item) => item.status !== 'CANCELLED');

    // A manually booked line for the same cycle supersedes the subscription
    // estimate, including when that line was explicitly cancelled.
    const subscriptionAmount = subscription?.isActive ? toNumber(subscription.amount) : 0;
    const subscriptionDueDate = toDate(subscription?.nextDueDate ?? null);
    const hasSubscriptionLine = subscriptionAmount > 0 && items.some((item) =>
      item.kind === 'SUPPORT' &&
      item.title.trim() === subscription?.title.trim() &&
      toNumber(item.amount) === subscriptionAmount &&
      toDate(item.dueDate) === subscriptionDueDate,
    );
    const unitemizedSupport = hasSubscriptionLine ? 0 : subscriptionAmount;
    const total = live.reduce((sum, item) => sum + toNumber(item.amount), unitemizedSupport);
    const supportTotal = live
      .filter((item) => item.kind === 'SUPPORT')
      .reduce((sum, item) => sum + toNumber(item.amount), unitemizedSupport);
    // Every payment counts toward the balance, including the on-account ones with no line.
    const paid = payments.reduce((sum, p) => sum + toNumber(p.amount), 0);

    return {
      items: items.map((item) => ({
        id: item.id,
        title: item.title,
        description: item.description,
        kind: item.kind,
        amount: toNumber(item.amount),
        dueDate: toDate(item.dueDate),
        status: item.status,
        paid: paidByItem.get(item.id) ?? 0,
      })),
      payments: payments.map((payment) => ({
        id: payment.id,
        itemId: payment.itemId,
        itemTitle: payment.item?.title ?? null,
        amount: toNumber(payment.amount),
        paidAt: toDate(payment.paidAt) as string,
        method: payment.method,
        reference: payment.reference,
        note: payment.note,
      })),
      subscription: subscription
        ? {
            title: subscription.title,
            amount: toNumber(subscription.amount),
            periodMonths: subscription.periodMonths,
            nextDueDate: toDate(subscription.nextDueDate),
            note: subscription.note,
            isActive: subscription.isActive,
          }
        : null,
      summary: {
        total,
        paid,
        balance: total - paid,
        supportTotal,
        unitemizedSupport,
        overdueCount: live.filter(
          (item) =>
            item.status === 'PENDING' &&
            item.dueDate !== null &&
            (toDate(item.dueDate) as string) < today,
        ).length + (unitemizedSupport > 0 && subscriptionDueDate && subscriptionDueDate < today ? 1 : 0),
      },
    };
  }

  /* ── Writes. Reachable only with the write passphrase (`BillingWriteGuard`). ── */

  async createItem(body: BillingItemDto) {
    return this.prisma.billingItem.create({ data: itemData(body) });
  }

  async updateItem(id: string, body: BillingItemDto) {
    await this.requireItem(id);
    return this.prisma.billingItem.update({ where: { id }, data: itemData(body) });
  }

  async deleteItem(id: string) {
    await this.requireItem(id);
    // The FK is ON DELETE SET NULL, so payments booked against this line survive as
    // on-account ones. Deleting a line must not quietly delete money that was paid.
    await this.prisma.billingItem.delete({ where: { id } });
    return { ok: true };
  }

  async createPayment(body: BillingPaymentDto) {
    if (body.itemId) await this.requireItem(body.itemId);
    return this.prisma.billingPayment.create({ data: paymentData(body) });
  }

  async updatePayment(id: string, body: BillingPaymentDto) {
    await this.requirePayment(id);
    if (body.itemId) await this.requireItem(body.itemId);
    return this.prisma.billingPayment.update({
      where: { id },
      data: paymentData(body),
    });
  }

  async deletePayment(id: string) {
    await this.requirePayment(id);
    await this.prisma.billingPayment.delete({ where: { id } });
    return { ok: true };
  }

  /** Singleton row, so this is an upsert rather than a create/update pair. */
  async saveSubscription(body: BillingSubscriptionDto) {
    const data = {
      title: body.title,
      amount: body.amount,
      periodMonths: body.periodMonths,
      nextDueDate: body.nextDueDate ? new Date(body.nextDueDate) : null,
      note: body.note ?? null,
      isActive: body.isActive,
    };
    return this.prisma.billingSubscription.upsert({
      where: { id: 'default' },
      create: { id: 'default', ...data },
      update: data,
    });
  }

  private async requireItem(id: string) {
    const item = await this.prisma.billingItem.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('این قلم یافت نشد');
    return item;
  }

  private async requirePayment(id: string) {
    const payment = await this.prisma.billingPayment.findUnique({ where: { id } });
    if (!payment) throw new NotFoundException('این پرداخت یافت نشد');
    return payment;
  }

  private readPassphrase(): string {
    return (this.config.get<string>('BILLING_ACCESS_PASSWORD') ?? '').trim();
  }

  private writePassphrase(): string {
    return (this.config.get<string>('BILLING_WRITE_PASSWORD') ?? '').trim();
  }

  /** Both passphrases feed the key, so rotating either one invalidates live tokens. */
  private sign(expiresAt: number, scope: BillingScope): string {
    const key = [
      this.readPassphrase(),
      this.writePassphrase(),
      this.config.get<string>('JWT_ACCESS_SECRET') ?? '',
    ].join(':');
    return createHmac('sha256', key)
      .update(`${expiresAt}.${scope}`)
      .digest('hex');
  }
}

/** Constant-time compare that tolerates differing lengths. */
function equals(a: string, b: string): boolean {
  const left = createHmac('sha256', 'compare').update(a).digest();
  const right = createHmac('sha256', 'compare').update(b).digest();
  return timingSafeEqual(left, right);
}

function toNumber(value: Prisma.Decimal): number {
  return Number(value);
}

function toDate(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function itemData(body: BillingItemDto) {
  return {
    title: body.title,
    description: body.description ?? null,
    kind: body.kind,
    amount: body.amount,
    dueDate: body.dueDate ? new Date(body.dueDate) : null,
    status: body.status,
    sortOrder: body.sortOrder ?? 0,
  };
}

function paymentData(body: BillingPaymentDto) {
  return {
    itemId: body.itemId ?? null,
    amount: body.amount,
    paidAt: new Date(body.paidAt),
    method: body.method ?? null,
    reference: body.reference ?? null,
    note: body.note ?? null,
  };
}
