import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { hash } from 'bcryptjs';
import { toLatinDigits } from '@schoolium/numerals';
import { Prisma } from '../../generated/prisma/client';
import { Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import type { AddParentDto, ParentImportRowDto } from './parents.dto';

export const PARENTS_PERMISSION = 'manage_students';

/** Parent ↔ child links are still an imported `app_records` table; every module reads it. */
const LINKS = 'public.parent_students';

export type ParentRelation = 'father' | 'mother' | 'guardian';

const RELATIONS: Record<string, ParentRelation> = {
  پدر: 'father',
  مادر: 'mother',
  سرپرست: 'guardian',
  ولی: 'guardian',
  قیم: 'guardian',
  father: 'father',
  mother: 'mother',
  guardian: 'guardian',
};
const RELATION_LABELS: Record<ParentRelation, string> = {
  father: 'پدر',
  mother: 'مادر',
  guardian: 'سرپرست',
};

/**
 * What a row did (or, in a preview, would do):
 * - `create` — a new parent account, linked to the student;
 * - `link`   — the national id already has a parent account, which gains this child;
 * - `exists` — that account is already linked to this child; the link is kept; a legacy mobile login may still be converted;
 * - `error`  — the row is skipped, and `message` says why.
 */
export type ParentRowOutcome = 'create' | 'link' | 'exists' | 'error';

export interface ParentRowResult {
  line: number;
  outcome: ParentRowOutcome;
  message?: string;
  studentId?: string;
  studentName?: string;
  relation?: ParentRelation;
  fullName?: string;
  mobile?: string;
  username?: string;
  /** Only for an account created or converted by this call — the one time it is ever shown. */
  password?: string;
}

interface Account {
  id: string;
  role: Role;
  fullName: string;
  username: string;
}

/** A row as the service runs it: the manual form names the student by id instead. */
type ImportRow = ParentImportRowDto & { studentId?: string };

/** Everything a batch is checked against, loaded once and kept current as rows run. */
interface Context {
  /** National id (10 digits) → student. */
  students: Map<string, { id: string; fullName: string }>;
  studentsById: Map<string, { id: string; fullName: string }>;
  /** Username → account, including non-parent collisions. */
  accounts: Map<string, Account>;
  legacyAccounts: Map<string, Account>;
  /** National ids created in this batch → first row. */
  fresh: Map<string, number>;
  /** `${parentId}|${studentId}` */
  links: Set<string>;
}

@Injectable()
export class ParentsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * P11-1. The bulk import behind «ورود اولیا از اکسل».
   *
   * One code path for the preview and the real run, so the preview cannot promise
   * something the run then does differently: each row is decided against the
   * database *and* the rows before it — the second child of a new national id is a
   * `link` to the account the first row creates, not a second account.
   *
   * The parent's national id is the username and initial password. Re-importing a
   * legacy mobile login converts that same account, preserving its children.
   */
  async importRows(
    rows: ImportRow[],
    commit: boolean,
    actor: AuthenticatedUser,
    action = 'parents.import',
  ) {
    const context = await this.context(rows);
    const seenPair = new Map<string, number>();
    const seenRole = new Map<string, { line: number; mobile: string }>();
    const results: ParentRowResult[] = [];

    for (const row of rows) {
      const result = this.decide(row, context);
      if (result.outcome !== 'error') {
        const pair = `${result.username}|${result.studentId}`;
        const role = `${result.studentId}|${result.relation}`;
        const earlier = seenRole.get(role);
        if (seenPair.has(pair)) {
          Object.assign(result, {
            outcome: 'error',
            message: `تکرار ردیف ${seenPair.get(pair)}`,
          });
        } else if (
          result.relation !== 'guardian' &&
          earlier &&
          earlier.mobile !== result.mobile
        ) {
          Object.assign(result, {
            outcome: 'error',
            message: `برای این دانش‌آموز در ردیف ${earlier.line} ${RELATION_LABELS[result.relation as ParentRelation]} دیگری آمده است`,
          });
        } else {
          seenPair.set(pair, row.line);
          seenRole.set(role, {
            line: row.line,
            mobile: result.mobile as string,
          });
        }
      }

      if (commit && result.outcome !== 'error')
        await this.apply(result, row, context);
      else if (!commit && result.outcome === 'create') {
        // Later rows of the same national id must see the account this one will create.
        context.accounts.set(result.username as string, {
          id: `planned:${result.username}`,
          role: Role.PARENT,
          fullName: result.fullName as string,
          username: result.username as string,
        });
        context.fresh.set(result.username as string, row.line);
        context.legacyAccounts.set(
          result.mobile as string,
          context.accounts.get(result.username as string) as Account,
        );
      }
      if (!commit && result.outcome !== 'error') {
        const account = context.accounts.get(result.username as string);
        if (account) {
          const planned = { ...account, username: result.username as string };
          context.accounts.set(result.username as string, planned);
          context.legacyAccounts.set(result.mobile as string, planned);
        }
      }
      if (result.outcome === 'create' || result.outcome === 'link') {
        const parent = context.accounts.get(result.username as string);
        if (parent) context.links.add(`${parent.id}|${result.studentId}`);
      }
      results.push(result);
    }

    if (commit) {
      await this.prisma.auditLog.create({
        data: {
          actorId: actor.id,
          action,
          entityType: 'user',
          metadata: { ...this.count(results) },
        },
      });
    }
    return { results, summary: this.count(results) };
  }

  /** P11-2. «افزودن ولی» on one student: the import, for one row. */
  async addToStudent(
    studentId: string,
    body: AddParentDto,
    actor: AuthenticatedUser,
  ) {
    const student = await this.prisma.user.findFirst({
      where: { id: studentId, role: Role.STUDENT },
      select: { id: true },
    });
    if (!student) throw new NotFoundException('دانش‌آموز پیدا نشد');
    const { results } = await this.importRows(
      [{ line: 1, studentId, ...body }],
      true,
      actor,
      'parent.add',
    );
    const [result] = results;
    if (result.outcome === 'error')
      throw new BadRequestException(result.message);
    return result;
  }

  /** The parents linked to one student, for the «اولیا» box on their file. */
  async ofStudent(studentId: string) {
    const links = (await this.links()).filter(
      (link) => link.studentId === studentId,
    );
    const parents = await this.prisma.user.findMany({
      where: { id: { in: links.map((link) => link.parentId) } },
      select: {
        id: true,
        fullName: true,
        username: true,
        phone: true,
        isActive: true,
        lastLoginAt: true,
      },
    });
    return links
      .map((link) => ({
        link,
        parent: parents.find((row) => row.id === link.parentId),
      }))
      .filter((row) => row.parent)
      .map(({ link, parent }) => ({
        linkId: link.id,
        relation: link.relation,
        parentId: parent?.id,
        fullName: parent?.fullName,
        mobile: parent?.phone ?? parent?.username,
        username: parent?.username,
        isActive: parent?.isActive,
        lastLoginAt: parent?.lastLoginAt?.toISOString() ?? null,
      }));
  }

  /**
   * Every parent account and its children, for the list on «اولیا».
   * A parent with no children left is still listed: the account is theirs to keep
   * for the next child, and the office can delete it from here if not.
   */
  async list() {
    const [parents, links] = await Promise.all([
      this.prisma.user.findMany({
        where: { role: Role.PARENT },
        select: {
          id: true,
          fullName: true,
          username: true,
          phone: true,
          isActive: true,
          lastLoginAt: true,
        },
        orderBy: { fullName: 'asc' },
      }),
      this.links(),
    ]);
    const students = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(links.map((link) => link.studentId))] } },
      select: { id: true, fullName: true },
    });
    const names = new Map(students.map((row) => [row.id, row.fullName]));
    return parents.map((parent) => ({
      id: parent.id,
      fullName: parent.fullName,
      mobile: parent.phone ?? parent.username,
      username: parent.username,
      isActive: parent.isActive,
      lastLoginAt: parent.lastLoginAt?.toISOString() ?? null,
      children: links
        .filter(
          (link) => link.parentId === parent.id && names.has(link.studentId),
        )
        .map((link) => ({
          id: link.studentId,
          fullName: names.get(link.studentId) as string,
          relation: link.relation,
        })),
    }));
  }

  /**
   * Unlinking takes the child off the account; it does not delete the account, which
   * may still have other children — and deleting a person is P9-7's job, by name.
   */
  async unlink(studentId: string, parentId: string, actor: AuthenticatedUser) {
    const doomed = (await this.links()).filter(
      (link) => link.studentId === studentId && link.parentId === parentId,
    );
    if (!doomed.length)
      throw new NotFoundException('این ولی به این دانش‌آموز وصل نیست');
    await this.prisma.$transaction([
      this.prisma.appRecord.deleteMany({
        where: {
          sourceTable: LINKS,
          sourceId: { in: doomed.map((link) => link.id) },
        },
      }),
      this.prisma.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'parent.unlink',
          entityType: 'user',
          entityId: parentId,
          metadata: { studentId },
        },
      }),
    ]);
    return { ok: true };
  }

  // ------------------------------------------------------------------ the rules

  private decide(row: ImportRow, context: Context): ParentRowResult {
    const fail = (message: string): ParentRowResult => ({
      line: row.line,
      outcome: 'error',
      message,
      fullName: cleanName(row.fullName) || undefined,
      mobile: row.mobile?.trim() || undefined,
    });

    let student = row.studentId
      ? context.studentsById.get(row.studentId)
      : undefined;
    if (!row.studentId) {
      if (!row.studentNationalId?.trim())
        return fail('کد ملی دانش‌آموز خالی است');
      const nationalId = normalizeNationalId(row.studentNationalId);
      if (!nationalId) return fail('کد ملی دانش‌آموز نامعتبر است');
      student = context.students.get(nationalId);
      if (!student) return fail('دانش‌آموزی با این کد ملی پیدا نشد');
    }
    if (!student) return fail('دانش‌آموز پیدا نشد');

    const relation = parseRelation(row.relation);
    if (!relation)
      return {
        ...fail('نسبت باید «پدر»، «مادر» یا «سرپرست» باشد'),
        studentId: student.id,
        studentName: student.fullName,
      };
    const base = {
      line: row.line,
      studentId: student.id,
      studentName: student.fullName,
      relation,
    };

    const fullName = cleanName(row.fullName);
    if (fullName.length < 2) return { ...fail('نام ولی خالی است'), ...base };
    const mobile = normalizeMobile(row.mobile);
    if (!mobile)
      return {
        ...fail('شماره موبایل نامعتبر است؛ مثل ۰۹۱۲۱۲۳۴۵۶۷'),
        ...base,
        fullName,
      };
    const username = normalizeNationalId(row.parentNationalId);
    if (!username)
      return {
        ...fail('کد ملی ولی نامعتبر یا خالی است'),
        ...base,
        fullName,
        mobile,
      };

    const result = { ...base, fullName, mobile, username };
    const namedAccount = context.accounts.get(username);
    const mobileAccount = context.legacyAccounts.get(mobile);
    if (namedAccount && mobileAccount && namedAccount.id !== mobileAccount.id) {
      return {
        ...result,
        outcome: 'error',
        message:
          'کد ملی و موبایل به دو حساب متفاوت تعلق دارند؛ ابتدا اطلاعات حساب‌ها را بررسی کنید',
      };
    }
    const account = namedAccount ?? mobileAccount;
    if (!account) return { ...result, outcome: 'create' };
    if (account.role !== Role.PARENT) {
      return {
        ...result,
        outcome: 'error',
        message: 'این کد ملی یا موبایل متعلق به حسابی است که ولی نیست',
      };
    }
    if (
      account.username !== username &&
      (!/^09\d{9}$/.test(account.username) || account.username !== mobile)
    ) {
      return {
        ...result,
        outcome: 'error',
        message: 'این موبایل متعلق به ولی با کد ملی دیگری است',
      };
    }
    context.accounts.set(username, account);
    // An existing account keeps its own name; the sheet does not rename people.
    const existing = { ...result, fullName: account.fullName };
    if (context.links.has(`${account.id}|${student.id}`))
      return {
        ...existing,
        outcome: 'exists',
        ...(account.username !== username
          ? {
              message:
                'نام کاربری و رمز اولیهٔ حساب موبایلی به کد ملی ولی تغییر می‌کند',
            }
          : {}),
      };
    const firstLine = context.fresh.get(username);
    if (firstLine === undefined) {
      return {
        ...existing,
        outcome: 'link',
        message:
          account.username === username
            ? 'حساب این کد ملی از قبل هست؛ رمزش تغییر نمی‌کند'
            : 'نام کاربری و رمز اولیهٔ حساب موبایلی به کد ملی ولی تغییر می‌کند',
      };
    }
    // The same family's next child: the account is the one an earlier row makes.
    return {
      ...existing,
      outcome: 'link',
      message:
        account.fullName === fullName
          ? `همان حساب ردیف ${firstLine}`
          : `همان حساب ردیف ${firstLine}؛ نام «${account.fullName}» ثبت می‌شود`,
    };
  }

  private async apply(
    result: ParentRowResult,
    row: ImportRow,
    context: Context,
  ) {
    const mobile = result.mobile as string;
    const username = result.username as string;
    const studentId = result.studentId as string;
    const relation = result.relation as ParentRelation;
    const writes: Prisma.PrismaPromise<unknown>[] = [];

    const account = context.accounts.get(username);
    let parentId = account?.id;
    if (result.outcome === 'create') {
      parentId = randomUUID();
      const password = username;
      writes.push(
        this.prisma.user.create({
          data: {
            id: parentId,
            email: `${username}@school.internal`,
            username,
            passwordHash: await hash(password, 12),
            fullName: result.fullName as string,
            phone: mobile,
            role: Role.PARENT,
          },
        }),
      );
      if (this.prisma.schoolMembership) {
        const studentMembership = await this.prisma.schoolMembership.findFirst({
          where: { userId: studentId },
          select: { schoolId: true },
        });
        if (studentMembership?.schoolId) {
          writes.push(
            this.prisma.schoolMembership.create({
              data: {
                userId: parentId,
                schoolId: studentMembership.schoolId,
                schoolRole: Role.PARENT,
              },
            }),
          );
        }
      }
      result.password = password;
    }
    if (account && account.username !== username) {
      writes.push(
        this.prisma.user.update({
          where: { id: account.id },
          data: {
            username,
            passwordHash: await hash(username, 12),
            tokenVersion: { increment: 1 },
          },
        }),
      );
      result.password = username;
    }
    if (result.outcome !== 'exists') {
      const id = randomUUID();
      const membership = await this.prisma.schoolMembership?.findFirst({
        where: { userId: studentId },
        select: { schoolId: true },
      });
      const schoolId =
        membership?.schoolId ??
        (await this.prisma.school?.findFirst({ select: { id: true } }))?.id ??
        '00000000-0000-0000-0000-000000000000';
      writes.push(
        this.prisma.appRecord.create({
          data: {
            schoolId,
            sourceTable: LINKS,
            sourceId: id,
            payload: {
              id,
              parent_id: parentId,
              student_id: studentId,
              relation,
              created_at: new Date().toISOString(),
            },
          },
        }),
      );
    }
    // The file's father and mother columns are the same facts; keep them in step.
    if (relation !== 'guardian') {
      const job = row.job?.trim() || undefined;
      const fields =
        relation === 'father'
          ? {
              fatherName: result.fullName,
              fatherPhone: mobile,
              ...(job ? { fatherJob: job } : {}),
            }
          : {
              motherName: result.fullName,
              motherPhone: mobile,
              ...(job ? { motherJob: job } : {}),
            };
      writes.push(
        this.prisma.studentProfile.upsert({
          where: { studentId },
          create: { studentId, ...fields },
          update: fields,
        }),
      );
    }

    try {
      await this.prisma.$transaction(writes);
    } catch (error: unknown) {
      delete result.password;
      result.outcome = 'error';
      result.message =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
          ? 'این شماره یا ایمیل قبلاً برای حساب دیگری ثبت شده است'
          : 'ثبت این ردیف به دلیل خطای سرور انجام نشد';
      return;
    }
    context.accounts.set(username, {
      id: parentId as string,
      role: Role.PARENT,
      fullName: result.fullName as string,
      username,
    });
    context.legacyAccounts.set(
      mobile,
      context.accounts.get(username) as Account,
    );
    if (result.outcome === 'create') context.fresh.set(username, row.line);
  }

  private async context(rows: ImportRow[]): Promise<Context> {
    const mobiles = rows
      .map((row) => normalizeMobile(row.mobile))
      .filter((value): value is string => !!value);
    const usernames = rows
      .map((row) => normalizeNationalId(row.parentNationalId))
      .filter((value): value is string => !!value);
    const [students, accounts, links] = await Promise.all([
      this.prisma.user.findMany({
        where: { role: Role.STUDENT },
        select: {
          id: true,
          username: true,
          fullName: true,
          studentProfile: { select: { nationalId: true } },
        },
      }),
      this.prisma.user.findMany({
        where: {
          OR: [
            { username: { in: [...usernames, ...mobiles] } },
            { role: Role.PARENT, phone: { in: mobiles } },
          ],
        },
        select: {
          id: true,
          username: true,
          phone: true,
          role: true,
          fullName: true,
        },
      }),
      this.links(),
    ]);

    const byNationalId = new Map<string, { id: string; fullName: string }>();
    const byId = new Map(
      students.map((student) => [
        student.id,
        { id: student.id, fullName: student.fullName },
      ]),
    );
    for (const student of students) {
      for (const raw of [
        student.studentProfile?.nationalId,
        student.username,
      ]) {
        const key = normalizeNationalId(raw);
        if (key && !byNationalId.has(key))
          byNationalId.set(key, { id: student.id, fullName: student.fullName });
      }
    }
    const byMobile = new Map<string, Account>();
    for (const account of accounts) {
      const mobile = /^09\d{9}$/.test(account.username)
        ? account.username
        : null;
      if (mobile) byMobile.set(mobile, account);
    }
    for (const account of accounts) {
      const phone = normalizeMobile(account.phone ?? undefined);
      if (phone && !byMobile.has(phone)) byMobile.set(phone, account);
    }
    return {
      students: byNationalId,
      studentsById: byId,
      accounts: new Map(accounts.map((account) => [account.username, account])),
      legacyAccounts: byMobile,
      fresh: new Map(),
      links: new Set(links.map((link) => `${link.parentId}|${link.studentId}`)),
    };
  }

  private async links() {
    const rows = await this.prisma.appRecord.findMany({
      where: { sourceTable: LINKS },
    });
    return rows.map((row) => {
      const payload = row.payload as Record<string, unknown>;
      return {
        id: row.sourceId,
        parentId: String(payload['parent_id']),
        studentId: String(payload['student_id']),
        relation: (payload['relation'] as ParentRelation | undefined) ?? null,
      };
    });
  }

  private count(results: ParentRowResult[]) {
    return {
      create: results.filter((row) => row.outcome === 'create').length,
      link: results.filter((row) => row.outcome === 'link').length,
      exists: results.filter((row) => row.outcome === 'exists').length,
      error: results.filter((row) => row.outcome === 'error').length,
    };
  }
}

// ------------------------------------------------------------------ normalisers

/**
 * Ten digits, or null. Excel stores a national id as a number, so the leading zeros
 * of `0012345678` are gone by the time the cell is read — and the students imported
 * from the old system lost theirs the same way. Eight or nine digits are padded back.
 */
export function normalizeNationalId(
  raw: string | null | undefined,
): string | null {
  const digits = toLatinDigits(String(raw ?? '')).replace(/[\s\-‌]/g, '');
  if (!/^\d{8,10}$/.test(digits)) return null;
  return digits.padStart(10, '0');
}

/** `09xxxxxxxxx`, or null. Accepts +98 / 0098 / 98 prefixes and a dropped leading 0. */
export function normalizeMobile(raw: string | null | undefined): string | null {
  let digits = toLatinDigits(String(raw ?? '')).replace(/[\s\-()‌+]/g, '');
  if (digits.startsWith('0098')) digits = `0${digits.slice(4)}`;
  else if (digits.startsWith('98') && digits.length === 12)
    digits = `0${digits.slice(2)}`;
  else if (digits.length === 10 && digits.startsWith('9'))
    digits = `0${digits}`;
  return /^09\d{9}$/.test(digits) ? digits : null;
}

function parseRelation(raw: string | undefined): ParentRelation | null {
  return RELATIONS[cleanName(raw).toLowerCase()] ?? null;
}

/** Trim, collapse spaces, and fold Arabic ي/ك into Persian ی/ک so one name is one spelling. */
function cleanName(raw: string | undefined): string {
  return (raw ?? '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\s+/g, ' ')
    .trim();
}
