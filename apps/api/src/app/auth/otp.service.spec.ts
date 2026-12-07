import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { hash } from 'bcryptjs';
import { Role } from '../../generated/prisma/enums';
import type { IranPayamakService } from '../notifications/iran-payamak.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuthService } from './auth.service';
import { normalisePhone, OtpService } from './otp.service';

const PHONE = '09120000000';

describe('normalisePhone', () => {
  it('accepts the shapes a family actually types', () => {
    for (const typed of ['09120000000', '+989120000000', '00989120000000', '9120000000', '0912 000 0000', '0912-000-0000', '۰۹۱۲۰۰۰۰۰۰۰']) {
      expect(normalisePhone(typed)).toBe(PHONE);
    }
  });

  it('rejects anything that is not an Iranian mobile', () => {
    for (const typed of ['', '0912000000', '091200000000', '02112345678', 'abcdefghijk']) {
      expect(normalisePhone(typed)).toBeNull();
    }
  });
});

describe('OtpService', () => {
  let service: OtpService;
  let challenges: Record<string, unknown>[];
  let users: { id: string; phone: string; role: Role; isActive: boolean }[];
  let sms: { sendOtp: jest.Mock };
  let auth: { loginAs: jest.Mock };
  let prisma: {
    otpChallenge: {
      findMany: jest.Mock;
      findFirst: jest.Mock;
      create: jest.Mock;
      updateMany: jest.Mock;
      deleteMany: jest.Mock;
    };
    user: { findMany: jest.Mock; findUnique: jest.Mock };
  };

  /** The code the service generated, read back off the row it wrote. */
  const sentCode = () => sms.sendOtp.mock.calls.at(-1)?.[1] as string;

  beforeEach(() => {
    challenges = [];
    users = [{ id: 'u1', phone: PHONE, role: Role.STUDENT, isActive: true }];
    sms = { sendOtp: jest.fn().mockResolvedValue({}) };
    auth = { loginAs: jest.fn().mockResolvedValue({ accessToken: 'a', refreshToken: 'r' }) };
    prisma = {
      otpChallenge: {
        findMany: jest.fn().mockImplementation(({ where }) =>
          Promise.resolve(
            challenges
              .filter((row) => row.phone === where.phone && (row.createdAt as Date) > where.createdAt.gt)
              .sort((a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime()),
          ),
        ),
        findFirst: jest.fn().mockImplementation(({ where }) =>
          Promise.resolve(
            challenges
              .filter((row) => row.phone === where.phone && !row.consumedAt)
              .sort((a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime())[0] ?? null,
          ),
        ),
        create: jest.fn().mockImplementation(({ data }) => {
          const row = { id: `c${challenges.length}`, attempts: 0, consumedAt: null, createdAt: new Date(), ...data };
          challenges.push(row);
          return Promise.resolve(row);
        }),
        updateMany: jest.fn().mockImplementation(({ where, data }) => {
          const row = challenges.find(
            (item) =>
              item.id === where.id &&
              (where.attempts === undefined || item.attempts === where.attempts) &&
              (where.consumedAt !== null || item.consumedAt === null),
          );
          if (!row) return Promise.resolve({ count: 0 });
          if (data.attempts) row.attempts = (row.attempts as number) + 1;
          if (data.consumedAt) row.consumedAt = data.consumedAt;
          return Promise.resolve({ count: 1 });
        }),
        deleteMany: jest.fn().mockResolvedValue({ count: 3 }),
      },
      user: {
        findMany: jest.fn().mockImplementation(({ where }) =>
          Promise.resolve(
            users.filter((user) => user.phone === where.phone && user.isActive && where.role.in.includes(user.role)),
          ),
        ),
        findUnique: jest.fn().mockImplementation(({ where }) =>
          Promise.resolve(users.find((user) => user.id === where.id) ?? null),
        ),
      },
    };
    service = new OtpService(
      prisma as unknown as PrismaService,
      auth as unknown as AuthService,
      sms as unknown as IranPayamakService,
    );
  });

  it('sends a six-digit code and says how long it lasts', async () => {
    const result = await service.request(` ${PHONE} `, '1.2.3.4');
    expect(result).toEqual({ sent: true, expiresInSeconds: 120, resendAfterSeconds: 90 });
    expect(sms.sendOtp).toHaveBeenCalledWith(PHONE, expect.stringMatching(/^\d{6}$/));
    // Only the hash is stored, never the code itself.
    expect(JSON.stringify(challenges)).not.toContain(sentCode());
  });

  it('answers the same for an unknown number, and still records the attempt', async () => {
    users = [];
    await expect(service.request(PHONE)).resolves.toEqual({
      sent: true,
      expiresInSeconds: 120,
      resendAfterSeconds: 90,
    });
    expect(sms.sendOtp).not.toHaveBeenCalled();
    expect(challenges).toHaveLength(1);
    expect(challenges[0].userId).toBeNull();
  });

  it('never sends to a staff number', async () => {
    users = [{ id: 's1', phone: PHONE, role: Role.TEACHER, isActive: true }];
    await service.request(PHONE);
    expect(sms.sendOtp).not.toHaveBeenCalled();
  });

  it('refuses a number that is not an Iranian mobile', async () => {
    await expect(service.request('02112345678')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('holds a second code back until the cooldown passes', async () => {
    await service.request(PHONE);
    await expect(service.request(PHONE)).rejects.toThrow(/ثانیه دیگر/);
    // Older than the 90s cooldown, and the next one goes out.
    challenges[0].createdAt = new Date(Date.now() - 91_000);
    await expect(service.request(PHONE)).resolves.toMatchObject({ sent: true });
  });

  it('caps the codes one number can cost the school in an hour', async () => {
    for (let index = 0; index < 5; index += 1) {
      await service.request(PHONE);
      challenges[index].createdAt = new Date(Date.now() - 91_000 * (5 - index));
    }
    await expect(service.request(PHONE)).rejects.toThrow(/یک ساعت دیگر/);
  });

  it('logs the family in with the right code', async () => {
    await service.request(PHONE);
    await expect(service.verify(PHONE, sentCode(), '1.2.3.4')).resolves.toMatchObject({ accessToken: 'a' });
    expect(auth.loginAs).toHaveBeenCalledWith(expect.objectContaining({ id: 'u1' }));
  });

  it('spends a code once — a replay gets nothing', async () => {
    await service.request(PHONE);
    const code = sentCode();
    await service.verify(PHONE, code);
    await expect(service.verify(PHONE, code)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(auth.loginAs).toHaveBeenCalledTimes(1);
  });

  it('counts a wrong guess and dies after five of them', async () => {
    await service.request(PHONE);
    const wrong = sentCode() === '000000' ? '111111' : '000000';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(service.verify(PHONE, wrong)).rejects.toBeInstanceOf(UnauthorizedException);
    }
    // The right code no longer helps: the challenge is spent on the guesses.
    await expect(service.verify(PHONE, sentCode())).rejects.toBeInstanceOf(UnauthorizedException);
    expect(auth.loginAs).not.toHaveBeenCalled();
  });

  it('refuses an expired code', async () => {
    await service.request(PHONE);
    challenges[0].expiresAt = new Date(Date.now() - 1);
    await expect(service.verify(PHONE, sentCode())).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('refuses the right code for a number with no account', async () => {
    users = [];
    await service.request(PHONE);
    // The code was never sent, so take it from a challenge written by hand.
    challenges[0].codeHash = await hash('123456', 10);
    await expect(service.verify(PHONE, '123456')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(auth.loginAs).not.toHaveBeenCalled();
  });

  it('refuses a deactivated account that still holds the number', async () => {
    await service.request(PHONE);
    users[0].isActive = false;
    await expect(service.verify(PHONE, sentCode())).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('sends nothing when two family accounts share one number', async () => {
    users = [
      { id: 'u1', phone: PHONE, role: Role.STUDENT, isActive: true },
      { id: 'u2', phone: PHONE, role: Role.PARENT, isActive: true },
    ];
    await service.request(PHONE);
    expect(sms.sendOtp).not.toHaveBeenCalled();
    expect(challenges[0].userId).toBeNull();
  });

  it('reports a gateway failure instead of pretending the code went out', async () => {
    sms.sendOtp.mockRejectedValue(new Error('اعتبار پنل کافی نیست'));
    await expect(service.request(PHONE)).rejects.toBeInstanceOf(BadRequestException);
  });
});
