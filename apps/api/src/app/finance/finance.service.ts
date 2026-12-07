import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { AttachmentOwnerType, ChequeStatus, InvoiceStatus, NotificationChannel, Role } from '../../generated/prisma/enums';
import { normalizeDigits } from '@schoolium/numerals';
import type { AuthenticatedUser } from '../auth/auth.types';
import { AttachmentsService } from '../attachments/attachments.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import type { ChequeStatusDto, InvoiceChequeDto, InvoiceDto, IssuePlanDto, PaymentDto, TuitionPlanDto } from './finance.dto';

/**
 * P7-10. A page of results, not the whole ledger. 50 is what a finance clerk scans
 * at once and 200 is the ceiling, so a wide search cannot pull every invoice in the
 * school into one response.
 */
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

export interface InvoiceQuery {
  studentId?: string;
  status?: InvoiceStatus;
  /** Free text over the student's name and the invoice's own identifiers. */
  q?: string;
  limit?: number;
  offset?: number;
}

/** Reading a ledger needs the same permission as writing one. */
export const FINANCE_PERMISSION = 'manage_finance';

@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly attachments: AttachmentsService,
  ) {}

  // -------------------------------------------------------------------- plans

  plans() {
    return this.prisma.tuitionPlan.findMany({
      where: { isActive: true },
      include: {
        options: {
          where: { isActive: true },
          orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }],
        },
      },
      orderBy: [{ academicYear: 'desc' }, { title: 'asc' }],
    });
  }

  createPlan(body: TuitionPlanDto, actor: AuthenticatedUser) {
    const optionTitles = body.options.map((option) => option.title.trim());
    if (new Set(optionTitles).size !== optionTitles.length) {
      throw new BadRequestException('نام روش‌های پرداخت باید متفاوت باشد');
    }
    return this.prisma.tuitionPlan.create({
      data: {
        title: body.title.trim(),
        academicYear: body.academicYear.trim(),
        studyFieldId: body.studyFieldId ?? null,
        isActive: body.isActive ?? true,
        createdById: actor.id,
        options: {
          create: body.options.map((option, index) => ({
            title: option.title.trim(),
            amount: option.amount,
            settlementDurationMonths: option.settlementDurationMonths,
            sortOrder: index,
          })),
        },
      },
    });
  }

  /** Retire, never delete: issued invoices point back at the plan they came from. */
  retirePlan(id: string) {
    return this.prisma.tuitionPlan.update({ where: { id }, data: { isActive: false } });
  }

  // ----------------------------------------------------------------- invoices

  /**
   * P7-10. Searching and paging happen here, in the query, not in the browser: the
   * dashboard used to filter whatever page it happened to have loaded, so a student
   * whose invoice sat on page two simply could not be found. `scope` is applied
   * first and separately from the search, so no `q` can widen what a parent sees.
   */
  async invoices(filter: InvoiceQuery, actor: AuthenticatedUser) {
    const scope = await this.studentScope(actor);
    const where: Prisma.InvoiceWhereInput = {
      ...(scope === 'all' ? (filter.studentId ? { studentId: filter.studentId } : {}) : { studentId: { in: scope } }),
      ...(filter.status ? { status: filter.status } : {}),
      ...this.searchWhere(filter.q),
    };
    const take = this.pageSize(filter.limit);
    const skip = Math.max(filter.offset ?? 0, 0);
    const [rows, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where,
        include: {
          student: { select: { id: true, fullName: true } },
          payments: { orderBy: { paidAt: 'desc' } },
          cheque: true,
        },
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
        take,
        skip,
      }),
      this.prisma.invoice.count({ where }),
    ]);
    // The cheque scans for the whole page in one query. Fetched here rather than by
    // the screen, because a per-invoice request would be fifty round trips for one
    // page — `listMany` exists for exactly this.
    const images = await this.attachments.listMany(
      AttachmentOwnerType.INVOICE_CHEQUE,
      rows.map((row) => row.id),
    );
    return {
      rows: rows.map((row) => ({
        ...row,
        ...this.balanceOf(row),
        chequeImages: images.get(row.id) ?? [],
      })),
      total,
      limit: take,
      offset: skip,
    };
  }

  async createInvoice(body: InvoiceDto, actor: AuthenticatedUser) {
    const dueDate = this.date(body.dueDate);
    const invoice = await this.prisma.invoice.create({
      data: {
        studentId: body.studentId,
        planId: body.planId ?? null,
        title: body.title.trim(),
        amount: body.amount,
        dueDate,
        note: body.note?.trim() || null,
        issuedById: actor.id,
      },
    });
    await this.announceInvoice(invoice.id);
    return invoice;
  }

  /**
   * P7-9. Issues the chosen option as one invoice per instalment.
   *
   * The option contributes the price and the settlement term; the caller contributes
   * how many instalments and how far apart. Those are independent — a 12-month option
   * paid in two cheques six months apart is the case the old `installments` column
   * could not express — so the only thing tying them together is the check below.
   *
   * The option's price is copied at issue time, so re-pricing the plan later never
   * restates this family's agreed bill.
   */
  async issuePlan(body: IssuePlanDto, actor: AuthenticatedUser) {
    const option = await this.prisma.tuitionPlanOption.findFirst({
      where: {
        id: body.planOptionId,
        isActive: true,
        plan: { isActive: true },
      },
      include: { plan: true },
    });
    if (!option) throw new NotFoundException('روش پرداخت طرح شهریه پیدا نشد');

    const { installmentCount, installmentIntervalMonths } = body;
    // The last instalment falls this many months after the first. A schedule that
    // runs past the term would quietly sell the family longer to pay than the price
    // was set for, which is a commercial decision and not an issuing clerk's to make.
    //
    // The first instalment is due at month 0, so a term of N months covers due dates
    // in months 0…N-1 and the comparison is `>=`, not `>`. That is what makes the
    // ordinary case — a 12-month option paid in 12 monthly instalments — fit exactly,
    // while 13 monthly instalments over a 12-month term is refused.
    const spanMonths = (installmentCount - 1) * installmentIntervalMonths;
    if (spanMonths >= option.settlementDurationMonths) {
      throw new BadRequestException(
        `سررسید آخرین قسط از مهلت تسویه این روش پرداخت (${option.settlementDurationMonths} ماه) فراتر می‌رود`,
      );
    }

    const first = this.date(body.firstDueDate);
    const total = Number(option.amount);
    const each = Math.floor(total / installmentCount);
    // The rounding remainder goes on the first instalment, so the parts always add
    // back up to the agreed total.
    const amounts = Array.from({ length: installmentCount }, (_, index) =>
      index === 0 ? total - each * (installmentCount - 1) : each,
    );

    const invoices = [];
    for (const [index, amount] of amounts.entries()) {
      const dueDate = this.addUtcMonths(first, index * installmentIntervalMonths);
      invoices.push(
        await this.prisma.invoice.create({
          data: {
            studentId: body.studentId,
            planId: option.planId,
            planOptionId: option.id,
            title: installmentCount > 1
              ? `${option.plan.title} — ${option.title} — قسط ${index + 1} از ${installmentCount}`
              : `${option.plan.title} — ${option.title}`,
            amount,
            dueDate,
            installmentNumber: index + 1,
            installmentCount,
            installmentIntervalMonths,
            issuedById: actor.id,
          },
        }),
      );
    }
    for (const invoice of invoices) await this.announceInvoice(invoice.id);
    return invoices;
  }

  async cancelInvoice(id: string) {
    const invoice = await this.prisma.invoice.findUnique({ where: { id }, include: { payments: true } });
    if (!invoice) throw new NotFoundException('صورتحساب پیدا نشد');
    // Cancelling a bill that has money against it would make the ledger lie; refund
    // it with a reversing payment first.
    if (invoice.payments.length) throw new BadRequestException('برای صورتحساب پرداخت‌شده، ابتدا پرداخت‌ها را تسویه کنید');
    return this.prisma.invoice.update({ where: { id }, data: { status: InvoiceStatus.CANCELLED } });
  }

  // ----------------------------------------------------------------- payments

  /**
   * Records money received. Payments are append-only and the invoice's status is
   * recomputed from them — never typed in — so "paid" always means the sums agree.
   */
  async recordPayment(invoiceId: string, body: PaymentDto, actor: AuthenticatedUser) {
    const invoice = await this.prisma.invoice.findUnique({ where: { id: invoiceId }, include: { payments: true } });
    if (!invoice) throw new NotFoundException('صورتحساب پیدا نشد');
    if (invoice.status === InvoiceStatus.CANCELLED) throw new BadRequestException('این صورتحساب لغو شده است');
    const { remaining } = this.balanceOf(invoice);
    if (body.amount > remaining) throw new BadRequestException(`مبلغ از باقیمانده (${remaining}) بیشتر است`);
    const paidAt = new Date(body.paidAt);
    if (Number.isNaN(paidAt.getTime())) throw new BadRequestException('تاریخ پرداخت نامعتبر است');

    const payment = await this.prisma.payment.create({
      data: {
        invoiceId,
        amount: body.amount,
        method: body.method,
        paidAt,
        reference: body.reference?.trim() || null,
        note: body.note?.trim() || null,
        recordedById: actor.id,
      },
    });
    await this.settle(invoiceId);
    return payment;
  }

  /** Recomputes an invoice's status from its payments. The single writer of `status`. */
  private async settle(invoiceId: string) {
    const invoice = await this.prisma.invoice.findUnique({ where: { id: invoiceId }, include: { payments: true } });
    if (!invoice || invoice.status === InvoiceStatus.CANCELLED) return;
    const { paid } = this.balanceOf(invoice);
    const status = paid >= Number(invoice.amount)
      ? InvoiceStatus.PAID
      : paid > 0
        ? InvoiceStatus.PARTIALLY_PAID
        : InvoiceStatus.ISSUED;
    await this.prisma.invoice.update({ where: { id: invoiceId }, data: { status } });
    if (status === InvoiceStatus.PAID) {
      // The bill is settled; the standing reminder about it no longer holds.
      for (const userId of [invoice.studentId, ...(await this.parentsOf(invoice.studentId))]) {
        await this.notifications.revoke(`invoice:${invoiceId}:${userId}`);
      }
    }
  }

  // -------------------------------------------------------------- P7-11 cheques

  /**
   * Creates or updates the cheque details for an invoice. Deliberately does **not**
   * touch `status`: the registered flag is the auditable half and moves only through
   * `setChequeStatus`, so a clerk correcting a bank name cannot also silently mark
   * the cheque as in hand.
   */
  async saveCheque(invoiceId: string, body: InvoiceChequeDto) {
    await this.requireInvoice(invoiceId);
    const data = {
      chequeNumber: body.chequeNumber?.trim() || null,
      bankName: body.bankName?.trim() || null,
      dueDate: body.dueDate ? this.date(body.dueDate) : null,
      note: body.note?.trim() || null,
    };
    return this.prisma.invoiceCheque.upsert({
      where: { invoiceId },
      create: { invoiceId, ...data },
      update: data,
    });
  }

  /**
   * The audited status change. Registering stamps who did it and when; un-registering
   * clears both, because a cleared flag that kept yesterday's signature would read as
   * though someone had registered the cheque and it had then un-registered itself.
   *
   * One method for both directions on purpose — two would eventually disagree about
   * what to do with the stamp.
   */
  async setChequeStatus(invoiceId: string, body: ChequeStatusDto, actor: AuthenticatedUser) {
    await this.requireInvoice(invoiceId);
    const registered = body.status === ChequeStatus.REGISTERED;
    const stamp = {
      status: body.status,
      registeredAt: registered ? new Date() : null,
      registeredById: registered ? actor.id : null,
    };
    return this.prisma.invoiceCheque.upsert({
      where: { invoiceId },
      create: { invoiceId, ...stamp },
      update: stamp,
    });
  }

  /**
   * Who may see and change an invoice's cheque image — the guard behind the
   * `INVOICE_CHEQUE` attachment owner type, keyed by the invoice's own id.
   *
   * Reading follows the ledger: the family whose bill it is, and finance staff. Only
   * finance may attach or remove the image, for the same reason only they may move
   * the status — a scan of a cheque is evidence, and a parent replacing it after the
   * fact would undo the point of recording it.
   */
  async chequeAccess(invoiceId: string, actor: AuthenticatedUser): Promise<{ read: boolean; write: boolean }> {
    const invoice = await this.prisma.invoice.findUnique({ where: { id: invoiceId }, select: { studentId: true } });
    if (!invoice) return { read: false, write: false };
    if (actor.role === Role.SUPER_ADMIN || actor.permissions.includes(FINANCE_PERMISSION)) {
      return { read: true, write: true };
    }
    const own = actor.id === invoice.studentId
      || (actor.role === Role.PARENT && (await this.childIds(actor.id)).includes(invoice.studentId));
    return { read: own, write: false };
  }

  // ------------------------------------------------------------ P7-7 balances

  /**
   * What a family still owes, per student. Computed from invoices and payments on
   * read — there is no stored balance column to drift out of step with the ledger.
   */
  async balance(actor: AuthenticatedUser, filter: { studentId?: string; q?: string; limit?: number; offset?: number } = {}) {
    const scope = await this.studentScope(actor);
    const where = scope === 'all'
      ? (filter.studentId ? { studentId: filter.studentId } : {})
      : { studentId: { in: scope } };
    const invoices = await this.prisma.invoice.findMany({
      where: { ...where, ...this.searchWhere(filter.q), status: { not: InvoiceStatus.CANCELLED } },
      include: { student: { select: { id: true, fullName: true } }, payments: true },
    });

    const byStudent = new Map<string, { studentId: string; studentName: string; billed: number; paid: number; overdue: number; invoices: number }>();
    const today = new Date();
    for (const invoice of invoices) {
      const row = byStudent.get(invoice.studentId) ?? {
        studentId: invoice.studentId,
        studentName: invoice.student.fullName,
        billed: 0,
        paid: 0,
        overdue: 0,
        invoices: 0,
      };
      const { paid, remaining } = this.balanceOf(invoice);
      row.billed += Number(invoice.amount);
      row.paid += paid;
      row.invoices += 1;
      if (remaining > 0 && invoice.dueDate < today) row.overdue += remaining;
      byStudent.set(invoice.studentId, row);
    }
    // Paged after aggregation, not before: a student's balance is the sum of all
    // their invoices, so cutting the invoice query short would report a smaller debt
    // than the family owes — the one error this screen must never make.
    const all = [...byStudent.values()]
      .map((row) => ({ ...row, outstanding: row.billed - row.paid }))
      .sort((a, b) => b.outstanding - a.outstanding);
    const take = this.pageSize(filter.limit);
    const skip = Math.max(filter.offset ?? 0, 0);
    return { rows: all.slice(skip, skip + take), total: all.length, limit: take, offset: skip };
  }

  /** Daily nudge about a bill past its due date, deduped so it reads as one reminder. */
  async remindOverdue() {
    const overdue = await this.prisma.invoice.findMany({
      where: {
        dueDate: { lt: new Date() },
        status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] },
      },
      include: { student: { select: { fullName: true } }, payments: true },
    });
    let notified = 0;
    for (const invoice of overdue) {
      const { remaining } = this.balanceOf(invoice);
      if (remaining <= 0) continue;
      for (const parentId of await this.parentsOf(invoice.studentId)) {
        notified += 1;
        await this.notifications.publish({
          userId: parentId,
          type: 'finance.overdue',
          title: `شهریه پرداخت‌نشده — ${invoice.student.fullName}`,
          body: `${invoice.title}: ${remaining} تومان باقیمانده`,
          link: '/finance',
          dedupeKey: `invoice:${invoice.id}:${parentId}`,
          channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
        });
      }
    }
    return `${overdue.length} صورتحساب سررسیدگذشته، ${notified} یادآوری`;
  }

  // ------------------------------------------------------------------ helpers

  private async requireInvoice(invoiceId: string) {
    const invoice = await this.prisma.invoice.findUnique({ where: { id: invoiceId } });
    if (!invoice) throw new NotFoundException('صورتحساب پیدا نشد');
    return invoice;
  }

  /** Bounded page size, so no caller can ask for the whole ledger at once. */
  private pageSize(limit?: number): number {
    if (!limit || limit < 1) return DEFAULT_PAGE_SIZE;
    return Math.min(Math.trunc(limit), MAX_PAGE_SIZE);
  }

  /**
   * P7-10. Free-text search across the things a clerk actually knows about a bill:
   * the student's name, the invoice's title and note, and the cheque's number.
   *
   * The term is folded through P0-4 first, so `۱۲۳۴` typed on a Persian keyboard
   * finds a cheque stored as `1234`. Both forms are tried, because the digits in a
   * name or a title are whatever was typed when the row was written, and folding
   * only the query would miss a row that itself holds Persian digits.
   */
  private searchWhere(q?: string): Prisma.InvoiceWhereInput {
    const raw = q?.trim();
    if (!raw) return {};
    const canonical = normalizeDigits(raw).trim();
    const terms = canonical && canonical !== raw ? [raw, canonical] : [raw];
    return {
      OR: terms.flatMap((term) => [
        { title: { contains: term, mode: 'insensitive' as const } },
        { note: { contains: term, mode: 'insensitive' as const } },
        { student: { fullName: { contains: term, mode: 'insensitive' as const } } },
        { cheque: { chequeNumber: { contains: term, mode: 'insensitive' as const } } },
      ]),
    };
  }

  private async announceInvoice(invoiceId: string) {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: { student: { select: { fullName: true } } },
    });
    if (!invoice) return;
    for (const parentId of await this.parentsOf(invoice.studentId)) {
      await this.notifications.publish({
        userId: parentId,
        type: 'finance.invoice',
        title: `صورتحساب تازه — ${invoice.student.fullName}`,
        body: `${invoice.title}: ${Number(invoice.amount)} تومان، سررسید ${invoice.dueDate.toISOString().slice(0, 10)}`,
        link: '/finance',
        dedupeKey: `invoice:${invoiceId}:${parentId}`,
      });
    }
  }

  private balanceOf(invoice: { amount: Prisma.Decimal; payments: { amount: Prisma.Decimal }[] }) {
    const paid = invoice.payments.reduce((sum, row) => sum + Number(row.amount), 0);
    return { paid, remaining: Math.max(Number(invoice.amount) - paid, 0) };
  }

  /**
   * A family sees its own ledger; everyone else needs the finance permission. The
   * read endpoints cannot simply carry `@Permissions('manage_finance')` like the
   * writes do, because parents and students must reach them too — so the check
   * lives here. Without it any staff account at all, including an admin who only
   * manages announcements, could read the whole school's billing.
   */
  private async studentScope(actor: AuthenticatedUser): Promise<'all' | string[]> {
    if (actor.role === Role.STUDENT) return [actor.id];
    if (actor.role === Role.PARENT) return this.childIds(actor.id);
    if (actor.role !== Role.SUPER_ADMIN && !actor.permissions.includes(FINANCE_PERMISSION)) {
      throw new ForbiddenException('اطلاعات مالی در اختیار واحد مالی است');
    }
    return 'all';
  }

  private date(value: string): Date {
    const parsed = new Date(value.length <= 10 ? `${value}T00:00:00.000Z` : value);
    if (Number.isNaN(parsed.getTime())) throw new BadRequestException('تاریخ نامعتبر است');
    return parsed;
  }

  /** Keeps the agreed day, or uses the target month's last day when it is shorter. */
  private addUtcMonths(date: Date, months: number): Date {
    const target = date.getUTCMonth() + months;
    const year = date.getUTCFullYear() + Math.floor(target / 12);
    const month = ((target % 12) + 12) % 12;
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay)));
  }

  private async parentsOf(studentId: string): Promise<string[]> {
    const rows = await this.prisma.appRecord.findMany({ where: { sourceTable: 'public.parent_students' } });
    return rows
      .map((row) => row.payload as Record<string, unknown>)
      .filter((row) => row['student_id'] === studentId)
      .map((row) => String(row['parent_id']));
  }

  private async childIds(parentId: string): Promise<string[]> {
    const rows = await this.prisma.appRecord.findMany({ where: { sourceTable: 'public.parent_students' } });
    return rows
      .map((row) => row.payload as Record<string, unknown>)
      .filter((row) => row['parent_id'] === parentId)
      .map((row) => String(row['student_id']));
  }
}
