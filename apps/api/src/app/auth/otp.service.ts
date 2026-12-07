import { BadRequestException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { compare, hash } from 'bcryptjs';
import { Role } from '../../generated/prisma/enums';
import { IranPayamakService } from '../notifications/iran-payamak.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';

/** Two minutes: long enough for an SMS to arrive, short enough that a seen code dies. */
const TTL_MS = 120_000;
/** A new code for the same number is refused until the last one is this old. */
const RESEND_AFTER_MS = 90_000;
/** Codes per number per hour. Stops a bill being run up on one family's number. */
const HOURLY_LIMIT = 5;
/** Wrong guesses allowed per code — 6 digits over 5 tries is 1 in 200,000. */
const MAX_ATTEMPTS = 5;

/** Who may log in this way. Staff keep passwords; see `familyFor`. */
const FAMILY_ROLES: Role[] = [Role.STUDENT, Role.PARENT];

export interface OtpRequestResult {
  /** Always true. Whether a code was really sent is deliberately not said — see below. */
  sent: true;
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

/**
 * Login by a code sent over SMS, for families (P13-8).
 *
 * The school hands out generated passwords to students and parents (P11-1), which is
 * exactly the friction this removes: a family types the mobile the school already
 * holds and the code that arrives on it. Staff are deliberately excluded — a teacher
 * or an admin account carries management permissions, and possession of a handset is a
 * weaker thing to hold them behind than their own password.
 *
 * What the responses do **not** say is as deliberate as what they do. A request always
 * answers the same way, whether or not the number belongs to anyone, and the rate
 * limits apply either way: an endpoint that answered differently would be a free tool
 * for finding out which families the school has, and whose number is whose.
 */
@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly sms: IranPayamakService,
  ) {}

  /**
   * Create a code for `phone` and send it. The challenge row is written even when no
   * account matches, so the cooldown and the hourly cap are counted per number rather
   * than per account — otherwise the limits themselves would reveal which numbers are
   * registered.
   */
  async request(rawPhone: string, ip?: string): Promise<OtpRequestResult> {
    const phone = normalisePhone(rawPhone);
    if (!phone) throw new BadRequestException('شمارهٔ موبایل معتبر نیست');

    const since = new Date(Date.now() - 3_600_000);
    const recent = await this.prisma.otpChallenge.findMany({
      where: { phone, createdAt: { gt: since } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    if (recent.length >= HOURLY_LIMIT) {
      throw new BadRequestException('تعداد درخواست‌های کد برای این شماره زیاد است. یک ساعت دیگر تلاش کنید.');
    }
    const last = recent[0]?.createdAt.getTime() ?? 0;
    const waitMs = last + RESEND_AFTER_MS - Date.now();
    if (waitMs > 0) {
      throw new BadRequestException(
        `کد قبلی ارسال شده است. ${Math.ceil(waitMs / 1000)} ثانیه دیگر می‌توانید کد تازه بخواهید.`,
      );
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const user = await this.familyFor(phone);
    await this.prisma.otpChallenge.create({
      data: {
        phone,
        codeHash: await hash(code, 10),
        userId: user?.id ?? null,
        expiresAt: new Date(Date.now() + TTL_MS),
        requestIp: ip ?? null,
      },
    });

    if (user) {
      // Sent straight through the gateway, not through the notification outbox: a
      // notification's text is stored and shown in the panel, and a one-time code must
      // be in neither. Awaited, unlike an outbox send, because the family is waiting
      // on this request and a gateway error is the answer to it.
      try {
        await this.sms.sendOtp(phone, code);
      } catch (error) {
        this.logger.error(
          `Login code to ${mask(phone)} failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw new BadRequestException('ارسال پیامک در این لحظه ممکن نشد. کمی بعد دوباره تلاش کنید.');
      }
    }

    return {
      sent: true,
      expiresInSeconds: Math.round(TTL_MS / 1000),
      resendAfterSeconds: Math.round(RESEND_AFTER_MS / 1000),
    };
  }

  /**
   * Check a code and issue the same session a password login does. Every failure says
   * the same thing: naming which part was wrong — unknown number, expired code, too
   * many tries — would turn this into an oracle for the parts it should not confirm.
   */
  async verify(rawPhone: string, code: string, ip?: string) {
    const phone = normalisePhone(rawPhone);
    if (!phone) throw new UnauthorizedException('کد وارد‌شده درست نیست');

    const challenge = await this.prisma.otpChallenge.findFirst({
      where: { phone, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    const wrong = new UnauthorizedException('کد وارد‌شده درست نیست یا منقضی شده است');
    if (!challenge || challenge.expiresAt <= new Date() || challenge.attempts >= MAX_ATTEMPTS) throw wrong;

    // Counted before the comparison, so a crash or a dropped connection mid-verify
    // cannot be used to retry a guess for free.
    const claimed = await this.prisma.otpChallenge.updateMany({
      where: { id: challenge.id, attempts: challenge.attempts, consumedAt: null },
      data: { attempts: { increment: 1 } },
    });
    if (!claimed.count) throw wrong;

    if (!(await compare(code.trim(), challenge.codeHash))) throw wrong;

    // Consumed before the session is issued, and only if it is still unconsumed: two
    // requests arriving with the same correct code must not yield two sessions.
    const consumed = await this.prisma.otpChallenge.updateMany({
      where: { id: challenge.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (!consumed.count) throw wrong;

    // A challenge created for a number with no account verifies no further than this:
    // the code was right, but there is nobody to log in as.
    if (!challenge.userId) throw wrong;
    const user = await this.prisma.user.findUnique({ where: { id: challenge.userId } });
    if (!user?.isActive || !FAMILY_ROLES.includes(user.role)) throw wrong;

    this.logger.log(`Login code accepted for ${mask(phone)} from ${ip ?? 'unknown ip'}`);
    return this.auth.loginAs(user);
  }

  /** Drop spent and expired challenges; scheduled by `AuthModule`. */
  async prune(hours = 24) {
    const { count } = await this.prisma.otpChallenge.deleteMany({
      where: { createdAt: { lt: new Date(Date.now() - hours * 3_600_000) } },
    });
    return count;
  }

  /**
   * The single active family account on this number, or null.
   *
   * Null for a staff number too, which is what keeps this path families-only. More
   * than one match is also null: the number cannot say who is logging in, and issuing
   * a session for either of them would be a guess. Every phone in production is
   * unique today (615 of them, checked 2026-11-06), so this is a guard against a
   * future import, and it is logged for the office to clean up.
   */
  private async familyFor(phone: string) {
    const matches = await this.prisma.user.findMany({
      where: { phone, isActive: true, role: { in: FAMILY_ROLES } },
      select: { id: true },
    });
    if (matches.length > 1) {
      this.logger.warn(`${matches.length} active family accounts share ${mask(phone)}; no code sent`);
      return null;
    }
    return matches[0] ?? null;
  }
}

/**
 * To the `09xxxxxxxxx` the school's own rows are in, so a number typed as `+98…`,
 * `0098…`, `9…` or with spaces and dashes still finds its account. Persian and Arabic
 * digits are folded too — a phone keyboard in Persian is the normal way to type here.
 */
export function normalisePhone(value: string): string | null {
  const latin = (value ?? '')
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660));
  let digits = latin.replace(/\D/g, '');
  if (digits.startsWith('0098')) digits = digits.slice(4);
  else if (digits.startsWith('98') && digits.length === 12) digits = digits.slice(2);
  if (digits.startsWith('9') && digits.length === 10) digits = `0${digits}`;
  return /^09\d{9}$/.test(digits) ? digits : null;
}

/** Never log a family's whole number. */
function mask(phone: string): string {
  return `${phone.slice(0, 4)}***${phone.slice(-2)}`;
}
