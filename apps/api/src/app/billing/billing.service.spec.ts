import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { BillingService } from './billing.service';

const READ = 'read-passphrase';
const WRITE = 'write-passphrase';

async function build(env: Record<string, string>) {
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      BillingService,
      { provide: PrismaService, useValue: {} },
      {
        provide: ConfigService,
        useValue: { get: (key: string) => env[key] },
      },
    ],
  }).compile();
  return module.get(BillingService);
}

describe('BillingService unlock', () => {
  const bothSet = {
    BILLING_ACCESS_PASSWORD: READ,
    BILLING_WRITE_PASSWORD: WRITE,
    JWT_ACCESS_SECRET: 'a'.repeat(32),
  };

  it('is disabled when neither passphrase is set', async () => {
    const service = await build({ JWT_ACCESS_SECRET: 'a'.repeat(32) });
    expect(service.isConfigured()).toBe(false);
    expect(() => service.unlock(READ)).toThrow(UnauthorizedException);
  });

  it('gives the read passphrase a read-scoped token and nothing more', async () => {
    const service = await build(bothSet);
    const { token, scope } = service.unlock(READ);
    expect(scope).toBe('read');
    expect(service.tokenScope(token)).toBe('read');
  });

  it('gives the write passphrase a write-scoped token', async () => {
    const service = await build(bothSet);
    const { token, scope } = service.unlock(WRITE);
    expect(scope).toBe('write');
    expect(service.tokenScope(token)).toBe('write');
  });

  it('rejects a wrong passphrase', async () => {
    const service = await build(bothSet);
    expect(() => service.unlock('nearly-right')).toThrow(UnauthorizedException);
  });

  it('refuses a token whose scope was edited upward', async () => {
    const service = await build(bothSet);
    const { token } = service.unlock(READ);
    // The signature covers the scope, so swapping the word must not buy write access.
    expect(service.tokenScope(token.replace('.read.', '.write.'))).toBeNull();
  });

  it('refuses an expired token', async () => {
    const service = await build(bothSet);
    const { token } = service.unlock(READ);
    const [, scope, signature] = token.split('.');
    expect(service.tokenScope(`${Date.now() - 1000}.${scope}.${signature}`)).toBeNull();
  });

  it('refuses a token signed before the passphrase was rotated', async () => {
    const before = await build(bothSet);
    const { token } = before.unlock(WRITE);
    const after = await build({ ...bothSet, BILLING_WRITE_PASSWORD: 'rotated-secret' });
    expect(after.tokenScope(token)).toBeNull();
  });

  it('falls back to full access when both passphrases are the same string', async () => {
    const service = await build({ ...bothSet, BILLING_ACCESS_PASSWORD: WRITE });
    expect(service.unlock(WRITE).scope).toBe('write');
  });

  it('treats a missing or malformed token as locked', async () => {
    const service = await build(bothSet);
    expect(service.tokenScope(undefined)).toBeNull();
    expect(service.tokenScope('')).toBeNull();
    expect(service.tokenScope('not-a-token')).toBeNull();
  });
});

describe('BillingService overview', () => {
  const supportTitle = 'پشتیبانی و میزبانی';
  const dueDate = new Date('2026-12-15T00:00:00Z');
  const subscription = {
    title: supportTitle,
    amount: 45_000_000,
    periodMonths: 3,
    nextDueDate: dueDate,
    note: null,
    isActive: true,
  };
  const support = {
    id: 'support',
    title: supportTitle,
    description: null,
    kind: 'SUPPORT',
    amount: 45_000_000,
    dueDate,
    status: 'PENDING',
  };
  const design = { ...support, id: 'design', title: 'طراحی و راه‌اندازی', kind: 'SETUP', amount: 557_600_000, dueDate: null };
  const virtualClass = { ...design, id: 'virtual', title: 'تغییرات کلاس مجازی', amount: 40_000_000 };

  function overview(items = [design, virtualClass], currentSubscription: typeof subscription | null = subscription) {
    const prisma = {
      billingItem: { findMany: jest.fn().mockResolvedValue(items) },
      billingPayment: { findMany: jest.fn().mockResolvedValue([{
        id: 'payment', itemId: null, amount: 550_000_000, paidAt: new Date('2026-11-11T00:00:00Z'),
      }]) },
      billingSubscription: { findUnique: jest.fn().mockResolvedValue(currentSubscription) },
    };
    return new BillingService(prisma as unknown as PrismaService, new ConfigService()).overview();
  }

  it('includes an active subscription without a matching ledger item in the balance', async () => {
    const result = await overview();
    expect(result.summary).toMatchObject({
      total: 642_600_000,
      paid: 550_000_000,
      balance: 92_600_000,
      supportTotal: 45_000_000,
      unitemizedSupport: 45_000_000,
    });
    expect(result.items.map((item) => item.id)).toEqual(['design', 'virtual']);
  });

  it.each(['PENDING', 'PAID'])('counts a matching %s line and its subscription only once', async (status) => {
    const result = await overview([design, virtualClass, { ...support, status }]);
    expect(result.summary).toMatchObject({
      total: 642_600_000,
      balance: 92_600_000,
      supportTotal: 45_000_000,
      unitemizedSupport: 0,
    });
  });

  it('counts booked support from another cycle as well as the active cycle', async () => {
    const previous = { ...support, dueDate: new Date('2026-09-15T00:00:00Z') };
    const result = await overview([design, virtualClass, previous]);
    expect(result.summary).toMatchObject({
      balance: 137_600_000,
      supportTotal: 90_000_000,
      unitemizedSupport: 45_000_000,
    });
  });

  it('keeps an explicitly cancelled cycle out of the balance', async () => {
    const result = await overview([design, virtualClass, { ...support, status: 'CANCELLED' }]);
    expect(result.summary).toMatchObject({ balance: 47_600_000, supportTotal: 0, unitemizedSupport: 0 });
  });

  it('counts booked support even when the subscription is inactive', async () => {
    const result = await overview([design, virtualClass, support], { ...subscription, isActive: false });
    expect(result.summary).toMatchObject({
      balance: 92_600_000,
      supportTotal: 45_000_000,
      unitemizedSupport: 0,
    });
  });

  it('counts an unpaid subscription with a past due date as overdue once', async () => {
    const past = new Date('2026-01-15T00:00:00Z');
    const overdue = { ...subscription, nextDueDate: past };
    const withoutLine = await overview([design, virtualClass], overdue);
    const withLine = await overview([design, virtualClass, { ...support, dueDate: past }], overdue);
    expect(withoutLine.summary.overdueCount).toBe(1);
    expect(withLine.summary.overdueCount).toBe(1);
  });
});
