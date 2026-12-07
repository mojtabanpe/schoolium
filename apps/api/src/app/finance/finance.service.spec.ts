import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ChequeStatus, InvoiceStatus, PaymentMethod, Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { AttachmentsService } from '../attachments/attachments.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { FinanceService } from './finance.service';

const clerk: AuthenticatedUser = { id: 'f1', role: Role.ADMIN, permissions: ['manage_finance'] } as AuthenticatedUser;
const parent: AuthenticatedUser = { id: 'p1', role: Role.PARENT, permissions: [] } as AuthenticatedUser;
const teacher: AuthenticatedUser = { id: 't1', role: Role.TEACHER, permissions: [] } as AuthenticatedUser;
/** An admin account that manages something else entirely. */
const contentAdmin: AuthenticatedUser = { id: 'a2', role: Role.ADMIN, permissions: ['manage_announcements'] } as AuthenticatedUser;

describe('FinanceService', () => {
  let service: FinanceService;
  let prisma: Record<string, Record<string, jest.Mock>>;
  let notifications: { publish: jest.Mock; revoke: jest.Mock };
  let attachments: { listMany: jest.Mock };

  const invoice = (amount: number, payments: { amount: number }[] = []) => ({
    id: 'i1', studentId: 's1', amount, dueDate: new Date('2026-01-01'), status: InvoiceStatus.ISSUED, payments,
    student: { id: 's1', fullName: 'علی' }, title: 'شهریه',
  });

  beforeEach(async () => {
    prisma = {
      tuitionPlan: { findMany: jest.fn().mockResolvedValue([]), create: jest.fn(), update: jest.fn() },
      tuitionPlanOption: { findFirst: jest.fn() },
      invoice: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(invoice(1000)),
        create: jest.fn().mockResolvedValue(invoice(1000)),
        update: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
      },
      invoiceCheque: { upsert: jest.fn().mockImplementation(({ create, update }) => Promise.resolve({ ...create, ...update })) },
      payment: { create: jest.fn().mockResolvedValue({ id: 'pay1' }) },
      appRecord: { findMany: jest.fn().mockResolvedValue([{ payload: { parent_id: 'p1', student_id: 's1' } }]) },
    };
    notifications = { publish: jest.fn(), revoke: jest.fn() };
    attachments = { listMany: jest.fn().mockResolvedValue(new Map()) };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FinanceService,
        { provide: PrismaService, useValue: prisma },
        { provide: NotificationsService, useValue: notifications },
        { provide: AttachmentsService, useValue: attachments },
      ],
    }).compile();
    service = module.get(FinanceService);
  });

  const pay = (amount: number) =>
    service.recordPayment('i1', { amount, method: PaymentMethod.CASH, paidAt: '2026-01-05' }, clerk);

  it('creates one plan with independently priced payment options', async () => {
    prisma['tuitionPlan']['create'].mockResolvedValue({ id: 'pl1' });

    await service.createPlan({
      title: 'شهریه سالانه',
      academicYear: '۱۴۰۵–۱۴۰۶',
      options: [
        { title: 'نقدی', amount: 4_000_000, settlementDurationMonths: 1 },
        { title: '۶ ماهه', amount: 4_500_000, settlementDurationMonths: 6 },
        { title: '۱۲ ماهه', amount: 5_000_000, settlementDurationMonths: 12 },
      ],
    }, clerk);

    expect(prisma['tuitionPlan']['create']).toHaveBeenCalledWith({
      data: expect.objectContaining({
        title: 'شهریه سالانه',
        options: {
          create: [
            { title: 'نقدی', amount: 4_000_000, settlementDurationMonths: 1, sortOrder: 0 },
            { title: '۶ ماهه', amount: 4_500_000, settlementDurationMonths: 6, sortOrder: 1 },
            { title: '۱۲ ماهه', amount: 5_000_000, settlementDurationMonths: 12, sortOrder: 2 },
          ],
        },
      }),
    });
  });

  it('refuses a payment larger than what is still owed', async () => {
    prisma['invoice']['findUnique'].mockResolvedValue(invoice(1000, [{ amount: 800 }]));
    await expect(pay(300)).rejects.toThrow('باقیمانده');
    await expect(pay(200)).resolves.toEqual({ id: 'pay1' });
  });

  it('derives the invoice status from its payments rather than trusting a field', async () => {
    prisma['invoice']['findUnique']
      .mockResolvedValueOnce(invoice(1000))
      .mockResolvedValueOnce(invoice(1000, [{ amount: 400 }]));
    await pay(400);
    expect(prisma['invoice']['update']).toHaveBeenCalledWith({ where: { id: 'i1' }, data: { status: InvoiceStatus.PARTIALLY_PAID } });

    prisma['invoice']['update'].mockClear();
    prisma['invoice']['findUnique']
      .mockResolvedValueOnce(invoice(1000, [{ amount: 400 }]))
      .mockResolvedValueOnce(invoice(1000, [{ amount: 400 }, { amount: 600 }]));
    await pay(600);
    expect(prisma['invoice']['update']).toHaveBeenCalledWith({ where: { id: 'i1' }, data: { status: InvoiceStatus.PAID } });
  });

  it('withdraws the overdue reminder once a bill is settled', async () => {
    prisma['invoice']['findUnique']
      .mockResolvedValueOnce(invoice(1000))
      .mockResolvedValueOnce(invoice(1000, [{ amount: 1000 }]));
    await pay(1000);
    expect(notifications.revoke).toHaveBeenCalledWith('invoice:i1:s1');
    expect(notifications.revoke).toHaveBeenCalledWith('invoice:i1:p1');
  });

  it('refuses to cancel an invoice that already has money against it', async () => {
    prisma['invoice']['findUnique'].mockResolvedValue(invoice(1000, [{ amount: 100 }]));
    await expect(service.cancelInvoice('i1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('splits a plan into instalments that add back up to the agreed total', async () => {
    prisma['tuitionPlanOption']['findFirst'].mockResolvedValue({
      id: 'po1',
      planId: 'pl1',
      title: 'نه‌ماهه',
      amount: 1000,
      settlementDurationMonths: 9,
      plan: { id: 'pl1', title: 'شهریه سالانه' },
    });
    prisma['invoice']['create'].mockImplementation(({ data }: { data: { amount: number } }) => Promise.resolve({ ...invoice(data.amount), ...data }));
    const invoices = await service.issuePlan({
      planOptionId: 'po1',
      studentId: 's1',
      firstDueDate: '2026-01-15',
      installmentCount: 3,
      installmentIntervalMonths: 3,
    }, clerk);
    expect(invoices.map((row) => Number(row.amount))).toEqual([334, 333, 333]);
    expect(invoices.reduce((sum, row) => sum + Number(row.amount), 0)).toBe(1000);
    expect(invoices.map((row) => row.dueDate.toISOString().slice(0, 10))).toEqual([
      '2026-01-15',
      '2026-04-15',
      '2026-07-15',
    ]);
  });

  it('uses the selected month interval and clamps short-month due dates', async () => {
    prisma['tuitionPlanOption']['findFirst'].mockResolvedValue({
      id: 'po1',
      planId: 'pl1',
      title: 'سه‌ماهه',
      amount: 300,
      settlementDurationMonths: 3,
      plan: { id: 'pl1', title: 'شهریه سالانه' },
    });
    prisma['invoice']['create'].mockImplementation(
      ({ data }: { data: { amount: number } }) => Promise.resolve({ ...invoice(data.amount), ...data }),
    );

    const invoices = await service.issuePlan({
      planOptionId: 'po1',
      studentId: 's1',
      firstDueDate: '2026-01-31',
      installmentCount: 3,
      installmentIntervalMonths: 1,
    }, clerk);

    expect(invoices.map((row) => row.dueDate.toISOString().slice(0, 10))).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
    ]);
  });

  it('shows a parent only their own children’s bills, and keeps teachers out', async () => {
    await service.invoices({}, parent);
    expect(prisma['invoice']['findMany'].mock.calls[0][0].where).toMatchObject({ studentId: { in: ['s1'] } });
    await expect(service.invoices({}, teacher)).rejects.toBeInstanceOf(ForbiddenException);
  });

  // The read endpoints carry no permission guard, because families use them too —
  // so staff without `manage_finance` must be refused here or not at all.
  it('refuses a staff account that does not manage finance', async () => {
    await expect(service.invoices({}, contentAdmin)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.balance(contentAdmin)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.invoices({}, clerk)).resolves.toBeDefined();
  });

  it('computes an outstanding balance from the ledger, flagging what is overdue', async () => {
    prisma['invoice']['findMany'].mockResolvedValue([
      { ...invoice(1000, [{ amount: 400 }]), dueDate: new Date('2020-01-01') },
      { ...invoice(500, []), dueDate: new Date('2999-01-01') },
    ]);
    const { rows } = await service.balance(clerk);
    expect(rows[0]).toMatchObject({ billed: 1500, paid: 400, outstanding: 1100, overdue: 600, invoices: 2 });
  });
  /* ── P7-9 settlement duration ───────────────────────────────────────────── */

  const option = (settlementDurationMonths: number, amount = 1200) => ({
    id: 'po1', planId: 'pl1', title: 'یک‌ساله', amount, settlementDurationMonths,
    plan: { id: 'pl1', title: 'شهریه سالانه' },
  });

  const issue = (installmentCount: number, installmentIntervalMonths: number) =>
    service.issuePlan(
      { planOptionId: 'po1', studentId: 's1', firstDueDate: '2026-01-15', installmentCount, installmentIntervalMonths },
      clerk,
    );

  it('lets a settlement term be paid in fewer, wider-spaced instalments', async () => {
    // The case the old `installments` column could not express: a 12-month option
    // settled in two payments six months apart.
    prisma['tuitionPlanOption']['findFirst'].mockResolvedValue(option(12));
    prisma['invoice']['create'].mockImplementation(
      ({ data }: { data: { amount: number } }) => Promise.resolve({ ...invoice(data.amount), ...data }),
    );
    const invoices = await issue(2, 6);
    expect(invoices.map((row) => row.dueDate.toISOString().slice(0, 10))).toEqual(['2026-01-15', '2026-07-15']);
    expect(invoices.reduce((sum, row) => sum + Number(row.amount), 0)).toBe(1200);
  });

  it('refuses a schedule whose last instalment falls outside the settlement term', async () => {
    prisma['tuitionPlanOption']['findFirst'].mockResolvedValue(option(12));
    prisma['invoice']['create'].mockImplementation(
      ({ data }: { data: { amount: number } }) => Promise.resolve({ ...invoice(data.amount), ...data }),
    );
    // 13 monthly instalments span 12 months from the first due date, which is past
    // the end of a 12-month term…
    await expect(issue(13, 1)).rejects.toThrow('مهلت تسویه');
    // …while 12 of them fit it exactly, and three quarterly ones sit well inside.
    await expect(issue(12, 1)).resolves.toHaveLength(12);
    await expect(issue(3, 3)).resolves.toHaveLength(3);
  });

  it('records the agreed instalment shape on every invoice it issues', async () => {
    prisma['tuitionPlanOption']['findFirst'].mockResolvedValue(option(12));
    prisma['invoice']['create'].mockImplementation(
      ({ data }: { data: { amount: number } }) => Promise.resolve({ ...invoice(data.amount), ...data }),
    );
    const invoices = await issue(3, 2);
    expect(invoices.map((row) => row.installmentNumber)).toEqual([1, 2, 3]);
    expect(invoices.every((row) => row.installmentCount === 3 && row.installmentIntervalMonths === 2)).toBe(true);
  });

  /* ── P7-11 cheques ──────────────────────────────────────────────────────── */

  it('stamps who registered a cheque, and clears the stamp when it is withdrawn', async () => {
    await service.setChequeStatus('i1', { status: ChequeStatus.REGISTERED }, clerk);
    const registered = prisma['invoiceCheque']['upsert'].mock.calls[0][0].update;
    expect(registered).toMatchObject({ status: ChequeStatus.REGISTERED, registeredById: 'f1' });
    expect(registered.registeredAt).toBeInstanceOf(Date);

    await service.setChequeStatus('i1', { status: ChequeStatus.NOT_REGISTERED }, clerk);
    // Not merely "no longer registered": the signature goes too, or the row would
    // read as though someone had registered it and it had un-registered itself.
    expect(prisma['invoiceCheque']['upsert'].mock.calls[1][0].update).toEqual({
      status: ChequeStatus.NOT_REGISTERED,
      registeredAt: null,
      registeredById: null,
    });
  });

  it('never lets cheque details edit the registered flag', async () => {
    await service.saveCheque('i1', { chequeNumber: '۱۲۳۴', bankName: 'ملت' });
    const written = prisma['invoiceCheque']['upsert'].mock.calls[0][0].update;
    expect(written).not.toHaveProperty('status');
    expect(written).not.toHaveProperty('registeredById');
  });

  it('fetches a whole page of cheque scans in one query, not one per invoice', async () => {
    prisma['invoice']['findMany'].mockResolvedValue([invoice(1000), { ...invoice(500), id: 'i2' }]);
    attachments.listMany.mockResolvedValue(new Map([['i1', [{ id: 'att1', fileName: 'cheque.jpg' }]]]));

    const { rows } = await service.invoices({}, clerk);

    expect(attachments.listMany).toHaveBeenCalledTimes(1);
    expect(attachments.listMany).toHaveBeenCalledWith('INVOICE_CHEQUE', ['i1', 'i2']);
    expect(rows[0].chequeImages).toEqual([{ id: 'att1', fileName: 'cheque.jpg' }]);
    // An invoice with no scan gets an empty list, not `undefined` for the screen to
    // guard against on every row.
    expect(rows[1].chequeImages).toEqual([]);
  });

  it('lets the family read a cheque but only finance change it', async () => {
    prisma['invoice']['findUnique'].mockResolvedValue({ studentId: 's1' });
    await expect(service.chequeAccess('i1', clerk)).resolves.toEqual({ read: true, write: true });
    await expect(service.chequeAccess('i1', parent)).resolves.toEqual({ read: true, write: false });
    await expect(service.chequeAccess('i1', teacher)).resolves.toEqual({ read: false, write: false });
  });

  /* ── P7-10 search ───────────────────────────────────────────────────────── */

  it('searches the whole ledger server-side, in either set of digits', async () => {
    await service.invoices({ q: '۱۲۳۴' }, clerk);
    const { where } = prisma['invoice']['findMany'].mock.calls[0][0];
    const searched = JSON.stringify(where.OR);
    // Folded to ASCII for a row stored canonically, and kept as typed for one whose
    // own text holds Persian digits.
    expect(searched).toContain('1234');
    expect(searched).toContain('۱۲۳۴');
    expect(searched).toContain('fullName');
    expect(searched).toContain('chequeNumber');
  });

  it('keeps a parent scoped to their own children even while searching', async () => {
    await service.invoices({ q: 'علی' }, parent);
    const { where } = prisma['invoice']['findMany'].mock.calls[0][0];
    // The scope is its own clause beside the search, never inside the OR — a term
    // that matched another family's invoice must still not reach this parent.
    expect(where.studentId).toEqual({ in: ['s1'] });
    expect(JSON.stringify(where.OR)).not.toContain('studentId');
  });

  it('bounds the page size however large a limit is asked for', async () => {
    await service.invoices({ limit: 10_000 }, clerk);
    expect(prisma['invoice']['findMany'].mock.calls[0][0].take).toBe(200);
    prisma['invoice']['findMany'].mockClear();
    await service.invoices({}, clerk);
    expect(prisma['invoice']['findMany'].mock.calls[0][0].take).toBe(50);
  });
});
