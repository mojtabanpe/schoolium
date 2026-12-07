import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { compare, hash } from 'bcryptjs';
import { Prisma } from '../../generated/prisma/client';
import { Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

interface CreateUserInput {
  email?: string;
  password?: string;
  full_name?: string;
  role?: string;
}

/**
 * App-records tables that name a person by id. They are not foreign keys — these rows
 * are still imported `app_records` payloads — so deleting the user leaves them behind
 * pointing at nobody unless they are purged here.
 */
const OWNED_RECORD_COLUMNS: Record<string, string[]> = {
  parent_students: ['student_id', 'parent_id'],
  attendance: ['student_id'],
  grades: ['student_id'],
  monthly_grades: ['student_id'],
  messages: ['sender_id', 'receiver_id'],
};

/** The accounts a super admin may set a password for. */
const RESETTABLE_ROLES: Role[] = [
  Role.TEACHER,
  Role.STAFF,
  Role.STUDENT,
  Role.PARENT,
];

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(private readonly prisma: PrismaService) {}

  async create(
    input: CreateUserInput,
    actor?: AuthenticatedUser,
    schoolId?: string | null,
  ) {
    const email = input.email?.trim().toLowerCase();
    if (
      !email ||
      !input.password ||
      input.password.length < 8 ||
      !input.full_name?.trim()
    ) {
      throw new BadRequestException(
        'نام، ایمیل و رمز حداقل ۸ نویسه‌ای الزامی است',
      );
    }
    const role = this.toRole(input.role);
    if (actor && actor.role !== Role.SUPER_ADMIN && role === Role.SUPER_ADMIN) {
      throw new ForbiddenException(
        'ساخت حساب مدیر ارشد فقط از عهدهٔ مدیر ارشد برمی‌آید',
      );
    }
    const base =
      (email.split('@')[0] || 'user')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 45) || 'user';
    try {
      let username = base.toLowerCase();
      let suffix = 1;
      while (await this.prisma.user.findUnique({ where: { username } }))
        username = `${base}-${suffix++}`;
      const user = await this.prisma.user.create({
        data: {
          email,
          username,
          passwordHash: await hash(input.password, 12),
          fullName: input.full_name.trim(),
          role,
        },
      });
      const targetSchoolId = schoolId ?? actor?.schoolId ?? null;
      if (targetSchoolId && this.prisma.schoolMembership) {
        await this.prisma.schoolMembership.create({
          data: { userId: user.id, schoolId: targetSchoolId, schoolRole: role },
        });
      }
      return { user: { id: user.id, email: user.email } };
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new BadRequestException(
          'این ایمیل یا نام کاربری قبلاً ثبت شده است',
        );
      }
      this.logger.error(
        'Account creation failed',
        error instanceof Error ? error.stack : String(error),
      );
      throw new InternalServerErrorException(
        'ثبت حساب کاربری به دلیل خطای سرور انجام نشد؛ با پشتیبانی تماس بگیرید',
      );
    }
  }

  /**
   * P9-4. The caller's own profile.
   *
   * A student or parent cannot read `profiles` through the data gateway — it is
   * staff-only there, and rightly so — which is why the dashboard used to show them a
   * blank identity and no role at all. This route answers for the caller only: there
   * is no id parameter to point somewhere else.
   */
  async me(actor: AuthenticatedUser, schoolId?: string | null) {
    const user = await this.prisma.user.findUnique({ where: { id: actor.id } });
    if (!user) throw new NotFoundException('کاربر پیدا نشد');
    const effectiveSchoolId = schoolId ?? actor.schoolId ?? null;
    return {
      // A parent's screens act *for* a child — booking counselling, reading a file —
      // and the parent links live in a staff-only table, so the answer comes from here.
      ...(user.role === Role.PARENT
        ? { children: await this.childrenOf(user.id, effectiveSchoolId) }
        : {}),
      id: user.id,
      email: user.email,
      username: user.username,
      full_name: user.fullName,
      phone: user.phone,
      avatar_url: user.avatarUrl,
      role: user.role.toLowerCase(),
      school_id: effectiveSchoolId,
      is_active: user.isActive,
      created_at: user.createdAt.toISOString(),
      last_login_at: user.lastLoginAt?.toISOString() ?? null,
      permissions: actor.permissions,
    };
  }

  private async childrenOf(
    parentId: string,
    schoolId?: string | null,
  ): Promise<{ id: string; full_name: string }[]> {
    const links = await this.prisma.appRecord.findMany({
      where: {
        sourceTable: 'public.parent_students',
        ...(schoolId ? { schoolId } : {}),
      },
    });
    const ids = links
      .map((row) => row.payload as Record<string, unknown>)
      .filter((row) => row['parent_id'] === parentId)
      .map((row) => String(row['student_id']));
    const students = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, fullName: true },
      orderBy: { fullName: 'asc' },
    });
    return students.map((student) => ({
      id: student.id,
      full_name: student.fullName,
    }));
  }

  /**
   * P9-4. Changing your own password — the one thing a student may edit about
   * themselves. The current password is required, so a machine left signed in is not
   * enough to lock its owner out of their own account.
   *
   * Every existing session dies with the old password: `tokenVersion` is bumped, which
   * invalidates issued access tokens, and the refresh tokens are revoked. The caller is
   * signed out too, and the dashboard sends them back to the login form — a password
   * change that leaves the old sessions alive is not a password change.
   */
  async changeOwnPassword(
    actor: AuthenticatedUser,
    currentPassword: string,
    newPassword: string,
  ) {
    if (!currentPassword || !newPassword)
      throw new BadRequestException('رمز فعلی و رمز جدید الزامی است');
    if (newPassword.length < 8)
      throw new BadRequestException('رمز جدید باید حداقل ۸ نویسه باشد');
    if (newPassword === currentPassword)
      throw new BadRequestException('رمز جدید باید با رمز فعلی فرق کند');

    const user = await this.prisma.user.findUnique({ where: { id: actor.id } });
    if (!user) throw new NotFoundException('کاربر پیدا نشد');
    if (!(await compare(currentPassword, user.passwordHash))) {
      throw new BadRequestException('رمز فعلی درست نیست');
    }

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash: await hash(newPassword, 12),
          tokenVersion: { increment: 1 },
        },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    return { ok: true, signedOut: true };
  }

  /**
   * A super admin sets the password of a teacher, student or parent who has lost theirs.
   *
   * Admin accounts are out of reach on purpose: one super admin must not be able to
   * take over another's account, and an admin resets their own password themselves.
   * Like a self-service change, it ends every session of the account, and it is logged.
   */
  async setPassword(actor: AuthenticatedUser, id: string, newPassword: string) {
    if (!newPassword || newPassword.length < 8) {
      throw new BadRequestException('رمز جدید باید حداقل ۸ نویسه باشد');
    }
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('کاربر پیدا نشد');
    if (!RESETTABLE_ROLES.includes(user.role)) {
      throw new ForbiddenException('رمز مدیران از این‌جا قابل تغییر نیست');
    }

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash: await hash(newPassword, 12),
          tokenVersion: { increment: 1 },
        },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.prisma.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'user.password.set',
          entityType: 'user',
          entityId: user.id,
          metadata: {
            fullName: user.fullName,
            username: user.username,
            role: user.role,
          },
        },
      }),
    ]);
    return { ok: true };
  }

  /**
   * P9-7. Delete a person and everything that belongs to them.
   *
   * This is a real delete, not the `is_active` toggle next to it: the school asked to
   * be able to remove an account that should never have existed. Three things it will
   * not do, because each one would destroy a record the school has to keep or lock it
   * out of its own panel:
   *
   * - **Yourself.** An admin deleting their own account cannot undo it.
   * - **The last super admin.** There would be nobody left who can grant permissions.
   * - **Anyone with money attached.** A student's invoices cascade with them, and an
   *   invoice or payment written *by* a staff member is `onDelete: Restrict` at the
   *   database. Both are the finance ledger, so deletion is refused with an
   *   explanation and «غیرفعال کردن» is offered instead — which keeps the history and
   *   still stops the login.
   */
  async remove(id: string, actor: AuthenticatedUser, schoolId?: string | null) {
    if (id === actor.id)
      throw new BadRequestException('حساب خودتان را نمی‌توانید حذف کنید');
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('کاربر پیدا نشد');

    if (
      actor.role !== Role.SUPER_ADMIN &&
      (user.role === Role.SUPER_ADMIN || user.role === Role.ADMIN)
    ) {
      throw new ForbiddenException(
        'حذف حساب مدیران فقط از عهدهٔ مدیر ارشد برمی‌آید',
      );
    }

    const effectiveSchoolId = schoolId ?? actor.schoolId ?? null;
    if (actor.role !== Role.SUPER_ADMIN && this.prisma.schoolMembership) {
      if (!effectiveSchoolId) {
        throw new ForbiddenException('حساب کاربری به هیچ مدرسه‌ای متصل نیست');
      }
      const targetMembership = await this.prisma.schoolMembership.findFirst({
        where: { userId: id, schoolId: effectiveSchoolId },
        select: { id: true },
      });
      if (!targetMembership) {
        throw new ForbiddenException('این کاربر متعلق به مدرسهٔ شما نیست');
      }
    }

    if (user.role === Role.SUPER_ADMIN) {
      const remaining = await this.prisma.user.count({
        where: { role: Role.SUPER_ADMIN, id: { not: id } },
      });
      if (!remaining)
        throw new BadRequestException('آخرین مدیر ارشد را نمی‌توان حذف کرد');
    }

    const [invoices, issued, payments] = await Promise.all([
      this.prisma.invoice.count({ where: { studentId: id } }),
      this.prisma.invoice.count({ where: { issuedById: id } }),
      this.prisma.payment.count({ where: { recordedById: id } }),
    ]);
    if (invoices || issued || payments) {
      throw new BadRequestException(
        'این حساب به سوابق مالی گره خورده است و حذف آن آن سوابق را از بین می‌برد؛ به‌جای حذف، حساب را غیرفعال کنید',
      );
    }

    await this.purgeRecords(id, effectiveSchoolId);
    await this.prisma.user.delete({ where: { id } });
    await this.prisma.auditLog.create({
      data: {
        ...(effectiveSchoolId ? { schoolId: effectiveSchoolId } : {}),
        actorId: actor.id,
        action: 'user.delete',
        entityType: 'user',
        entityId: id,
        metadata: {
          fullName: user.fullName,
          username: user.username,
          role: user.role,
        },
      },
    });
    return { id };
  }

  /** Drop the `app_records` rows that named this person, so no screen renders a ghost. */
  private async purgeRecords(
    userId: string,
    schoolId?: string | null,
  ): Promise<void> {
    for (const [table, columns] of Object.entries(OWNED_RECORD_COLUMNS)) {
      const rows = await this.prisma.appRecord.findMany({
        where: {
          sourceTable: `public.${table}`,
          ...(schoolId ? { schoolId } : {}),
        },
      });
      const doomed = rows
        .filter((row) =>
          columns.some(
            (column) =>
              (row.payload as Record<string, unknown>)[column] === userId,
          ),
        )
        .map((row) => row.sourceId);
      if (!doomed.length) continue;
      await this.prisma.appRecord.deleteMany({
        where: {
          sourceTable: `public.${table}`,
          ...(schoolId ? { schoolId } : {}),
          sourceId: { in: doomed },
        },
      });
    }
  }

  private toRole(value?: string): Role {
    const normalized = value?.toUpperCase();
    if (normalized && Object.values(Role).includes(normalized as Role))
      return normalized as Role;
    throw new BadRequestException('نقش کاربر معتبر نیست');
  }
}
