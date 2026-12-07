import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Role, SuggestionStatus } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { classTeacherIds } from '../academics/teaching-scope';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import type { HandleSuggestionDto, SuggestionDto } from './suggestions.dto';

/** The handling permission. Triage screens are gated on it; submitting needs nothing. */
export const SUGGESTIONS_PERMISSION = 'manage_suggestions';

/** The office: reachable by every account, whatever class they sit in. */
const OFFICE_ROLES = [Role.ADMIN, Role.SUPER_ADMIN, Role.STAFF];

@Injectable()
export class SuggestionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(body: SuggestionDto, actor: AuthenticatedUser) {
    if (body.recipientId) {
      if (body.recipientId === actor.id) throw new BadRequestException('گیرنده نمی‌تواند خودتان باشد');
      const recipient = await this.prisma.user.findUnique({ where: { id: body.recipientId }, select: { isActive: true } });
      if (!recipient?.isActive) throw new BadRequestException('گیرنده پیدا نشد یا حساب او غیرفعال است');
      // The picker already offers only these people; checked again here because the
      // list is not the lock — a recipient id typed into the request would otherwise
      // open a private line to anyone in the school.
      const allowed = await this.recipients(actor);
      if (!allowed.some((person) => person.id === body.recipientId)) {
        throw new ForbiddenException('این شخص در فهرست گیرندگان شما نیست');
      }
    }
    return this.prisma.suggestion.create({
      data: {
        recipientId: body.recipientId ?? null,
        category: body.category,
        title: body.title.trim(),
        body: body.body.trim(),
        // P14-3. Anonymous sending is withdrawn: every message carries its author.
        // The DTO still accepts the flag so an old open tab does not fail validation.
        isAnonymous: false,
        authorId: actor.id,
      },
      select: { id: true, category: true, title: true, status: true, createdAt: true, isAnonymous: true },
    });
  }

  private isAdmin(actor: AuthenticatedUser) {
    return actor.role === Role.ADMIN || actor.role === Role.SUPER_ADMIN;
  }

  /**
   * Who this caller may address.
   *
   * Staff write to anyone. A student — and a parent, on their children's behalf —
   * writes to the people responsible for them: the teachers of their own class and
   * the office. It used to be every active account, so the picker read as a directory
   * of the school's other students, which is not what a suggestion box is for.
   */
  async recipients(actor: AuthenticatedUser) {
    // P14-2. Never a student, for anyone: staff used to get every active account, so
    // the picker still listed students even after families' lists were narrowed.
    const where = this.isStaff(actor)
      ? { isActive: true, id: { not: actor.id }, role: { not: Role.STUDENT } }
      : {
          isActive: true,
          id: { not: actor.id },
          OR: [
            { role: { in: OFFICE_ROLES } },
            { role: Role.TEACHER, id: { in: [...(await this.ownTeacherIds(actor))] } },
          ],
        };
    return this.prisma.user.findMany({
      where,
      select: { id: true, fullName: true, role: true },
      orderBy: [{ role: 'asc' }, { fullName: 'asc' }],
      take: 2000,
    });
  }

  private isStaff(actor: AuthenticatedUser) {
    return this.isAdmin(actor) || actor.role === Role.TEACHER || actor.role === Role.STAFF;
  }

  /** The teachers of the caller's own class, or of their children's classes. */
  private async ownTeacherIds(actor: AuthenticatedUser): Promise<Set<string>> {
    const studentIds =
      actor.role === Role.STUDENT
        ? [actor.id]
        : actor.role === Role.PARENT
          ? await this.childIds(actor.id)
          : [];
    if (!studentIds.length) return new Set();
    const rows = await this.prisma.user.findMany({
      where: { id: { in: studentIds } },
      select: { classId: true },
    });
    const classIds = [...new Set(rows.flatMap((row) => (row.classId ? [row.classId] : [])))];
    return classTeacherIds(this.prisma, classIds);
  }

  private async childIds(parentId: string): Promise<string[]> {
    const rows = await this.prisma.appRecord.findMany({
      where: { sourceTable: 'public.parent_students' },
    });
    return rows
      .map((row) => row.payload as Record<string, unknown>)
      .filter((payload) => String(payload['parent_id']) === parentId)
      .map((payload) => String(payload['student_id']));
  }

  async approve(id: string, actor: AuthenticatedUser) {
    if (!this.isAdmin(actor)) throw new ForbiddenException('فقط ادمین می‌تواند پیشنهاد را تأیید کند');
    const row = await this.prisma.suggestion.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('پیشنهاد پیدا نشد');
    if (row.status === SuggestionStatus.REJECTED) throw new BadRequestException('پیشنهاد رد شده قابل تأیید نیست');
    const updated = await this.prisma.suggestion.update({ where: { id }, data: {
      approvedAt: row.approvedAt ?? new Date(), approvedById: row.approvedById ?? actor.id,
    } });
    if (row.recipientId) await this.notifications.publish({
      userId: row.recipientId, type: 'suggestion.approved', title: 'پیشنهاد جدید برای شما',
      link: '/suggestions', dedupeKey: `suggestion:approved:${id}:${row.recipientId}`,
    });
    return updated;
  }

  async list(filter: { status?: SuggestionStatus }, actor: AuthenticatedUser) {
    const isHandler = this.isAdmin(actor);
    const rows = await this.prisma.suggestion.findMany({
      where: {
        ...(filter.status ? { status: filter.status } : {}),
        ...(isHandler ? {} : { OR: [{ authorId: actor.id }, { recipientId: actor.id, approvedAt: { not: null } }] }),
      },
      include: {
        author: { select: { id: true, fullName: true, role: true } },
        recipient: { select: { id: true, fullName: true, role: true } },
        handledBy: { select: { fullName: true } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 300,
    });
    return rows.map((row) => ({
      ...row,
      mine: row.authorId === actor.id,
      answerable: isHandler || (!!row.approvedAt && row.recipientId === actor.id),
      author: row.isAnonymous && !isHandler && row.authorId !== actor.id ? null : row.author,
      authorId: row.isAnonymous && !isHandler && row.authorId !== actor.id ? null : row.authorId,
      // The clock a school is judged by: how long the family waited for an answer.
      responseHours: row.respondedAt
        ? Math.round(((row.respondedAt.getTime() - row.createdAt.getTime()) / 3_600_000) * 10) / 10
        : null,
    }));
  }

  async handle(id: string, body: HandleSuggestionDto, actor: AuthenticatedUser) {
    const suggestion = await this.prisma.suggestion.findUnique({ where: { id } });
    if (!suggestion) throw new NotFoundException('پیشنهاد پیدا نشد');
    if (!this.isAdmin(actor) && (suggestion.recipientId !== actor.id || !suggestion.approvedAt)) {
      throw new ForbiddenException('این پیشنهاد هنوز تأیید نشده یا برای شما نیست');
    }
    if (!suggestion.approvedAt && body.status !== SuggestionStatus.REJECTED) throw new BadRequestException('ابتدا پیشنهاد را تأیید کنید');
    if (body.status === SuggestionStatus.NEW) throw new BadRequestException('بازگرداندن به وضعیت اولیه ممکن نیست');
    const answering = body.status === SuggestionStatus.ANSWERED || body.status === SuggestionStatus.REJECTED;
    if (answering && !body.response?.trim() && !suggestion.response) {
      throw new BadRequestException('برای پاسخ یا رد، متن پاسخ لازم است');
    }

    const updated = await this.prisma.suggestion.update({
      where: { id },
      data: {
        status: body.status,
        response: body.response?.trim() ?? suggestion.response,
        handledById: actor.id,
        // The first answer stamps the clock; a later edit does not restart it.
        respondedAt: answering ? suggestion.respondedAt ?? new Date() : suggestion.respondedAt,
      },
    });

    if (answering) {
      // Even an anonymous suggestion reaches its author: anonymity is from the staff
      // reading it, not from the system that has to deliver the reply.
      await this.notifications.publish({
        userId: suggestion.authorId,
        type: 'suggestion.answered',
        title: 'پاسخ به پیشنهاد شما',
        body: suggestion.title,
        link: '/suggestions',
        dedupeKey: `suggestion:${id}:${suggestion.authorId}`,
      });
    }
    return { ...updated, authorId: suggestion.isAnonymous && !this.isAdmin(actor) && suggestion.authorId !== actor.id ? null : suggestion.authorId };
  }

  /** How the school is doing at answering: volume, backlog and time to respond. */
  async stats() {
    const rows = await this.prisma.suggestion.findMany({
      select: { category: true, status: true, createdAt: true, respondedAt: true },
    });
    const answered = rows.filter((row) => row.respondedAt);
    const byCategory = new Map<string, number>();
    for (const row of rows) byCategory.set(row.category, (byCategory.get(row.category) ?? 0) + 1);
    return {
      total: rows.length,
      open: rows.filter((row) => row.status === SuggestionStatus.NEW || row.status === SuggestionStatus.IN_REVIEW).length,
      answered: answered.length,
      averageResponseHours: answered.length
        ? Math.round(
            (answered.reduce((sum, row) => sum + ((row.respondedAt as Date).getTime() - row.createdAt.getTime()), 0) /
              answered.length /
              3_600_000) * 10,
          ) / 10
        : null,
      byCategory: [...byCategory.entries()].map(([category, count]) => ({ category, count })),
    };
  }
}
