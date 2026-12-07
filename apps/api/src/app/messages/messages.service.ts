import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { classTeacherIds } from '../academics/teaching-scope';
import { DataService } from '../data/data.service';
import { PrismaService } from '../prisma/prisma.service';

type Row = Record<string, unknown>;

const OFFICE_ROLES = [Role.ADMIN, Role.SUPER_ADMIN, Role.STAFF];

export interface MessageView {
  id: string;
  thread_id: string;
  sender_id: string;
  sender_name: string | null;
  receiver_id: string | null;
  receiver_name: string | null;
  body: string;
  is_read: boolean;
  created_at: string;
}

/**
 * School messaging, addressed person to person: a family writes to one of its own
 * teachers or to the office, and staff write to any student, parent or colleague. A
 * message left unaddressed goes to «دفتر مدرسه» — every office account sees it.
 * (Suggestions are the other channel: moderated, and about the school, not a person.)
 *
 * The rows stay in the `messages` app-record table they were imported into. What
 * changes is who may read what. The generic `/data/query` gateway can only check a
 * single filter, so a family could list neither the school's replies (sent *by* staff)
 * nor a conversation by its thread — the screen either showed half a conversation or
 * was refused outright. Here a thread belongs to everyone who wrote in it or was
 * written to, and staff see every thread.
 */
@Injectable()
export class MessagesService {
  constructor(
    private readonly data: DataService,
    private readonly prisma: PrismaService,
  ) {}

  /** The newest message of each thread the caller may see, newest thread first. */
  async threads(actor: AuthenticatedUser): Promise<MessageView[]> {
    const rows = await this.visible(actor);
    const latest = new Map<string, Row>();
    for (const row of rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))) {
      const thread = String(row.thread_id);
      if (!latest.has(thread)) latest.set(thread, row);
    }
    return this.view([...latest.values()]);
  }

  async thread(threadId: string, actor: AuthenticatedUser): Promise<MessageView[]> {
    const rows = await this.threadRows(threadId);
    if (!rows.length) throw new NotFoundException('گفتگو پیدا نشد');
    if (!this.canOpen(rows, actor)) throw new ForbiddenException('این گفتگو مربوط به شما نیست');
    return this.view(rows.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))));
  }

  /**
   * A new thread when `threadId` is absent, addressed to `recipientId` (a family may
   * leave it empty to write to the office). A reply goes to the other party of the
   * thread.
   */
  async send(body: string, threadId: string | undefined, recipientId: string | undefined, actor: AuthenticatedUser): Promise<MessageView> {
    let receiver: string | null = null;
    if (threadId) {
      const rows = await this.threadRows(threadId);
      if (!rows.length) throw new NotFoundException('گفتگو پیدا نشد');
      if (!this.canOpen(rows, actor)) throw new ForbiddenException('این گفتگو مربوط به شما نیست');
      receiver = this.otherParty(rows, actor.id) ?? (this.isStaff(actor) ? await this.familyMember(rows) : null);
    } else if (recipientId) {
      if (recipientId === actor.id) throw new BadRequestException('گیرنده نمی‌تواند خودتان باشد');
      // The picker is not the lock: an id typed into the request is checked too.
      if (!(await this.recipients(actor)).some((person) => person.id === recipientId)) {
        throw new ForbiddenException('امکان ارسال پیام به این شخص را ندارید');
      }
      receiver = recipientId;
    } else if (this.isStaff(actor)) {
      throw new BadRequestException('گیرندهٔ پیام را انتخاب کنید');
    }
    const row = await this.data.insertOne('messages', {
      thread_id: threadId ?? randomUUID(),
      sender_id: actor.id,
      receiver_id: receiver,
      body: body.trim(),
      is_read: false,
      parent_message_id: null,
    });
    const [view] = await this.view([row]);
    return view;
  }

  /**
   * Who the caller may write to. Staff: any active account. A student or parent:
   * the teachers of their own (or their children's) classes, and the office.
   */
  async recipients(actor: AuthenticatedUser) {
    const where = this.isStaff(actor)
      ? { isActive: true, id: { not: actor.id } }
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

  /**
   * P13-1. The office erases a message, or a whole conversation, for good: the panel
   * is where a misdirected or abusive message is dealt with, and until now nothing in
   * it could take one back. Only the office — a teacher reads a thread, it is not
   * theirs to rewrite, and a family deleting its own half would leave the school
   * answering a question nobody can read any more.
   */
  async remove(messageId: string, actor: AuthenticatedUser): Promise<{ id: string }> {
    this.assertMayDelete(actor);
    const row = await this.data.findOne('messages', [{ column: 'id', operator: 'eq', value: messageId }]);
    if (!row) throw new NotFoundException('پیام پیدا نشد');
    await this.data.deleteOne('messages', messageId);
    return { id: messageId };
  }

  /** The whole conversation, so a thread need not be emptied message by message. */
  async removeThread(threadId: string, actor: AuthenticatedUser): Promise<{ threadId: string; deleted: number }> {
    this.assertMayDelete(actor);
    const rows = await this.threadRows(threadId);
    if (!rows.length) throw new NotFoundException('گفتگو پیدا نشد');
    for (const row of rows) await this.data.deleteOne('messages', String(row.id));
    return { threadId, deleted: rows.length };
  }

  /**
   * Narrower than `isOffice`, which `STAFF` is part of: a secretary reads every
   * thread so the office can answer one, which is not a reason to let them erase it.
   */
  private assertMayDelete(actor: AuthenticatedUser) {
    if (actor.role !== Role.SUPER_ADMIN && actor.role !== Role.ADMIN) {
      throw new ForbiddenException('حذف پیام تنها در اختیار مدیر مدرسه است');
    }
  }

  /** The office reads every thread; anyone else the threads they are part of. */
  private async visible(actor: AuthenticatedUser): Promise<Row[]> {
    const all = await this.data.findMany('messages', []);
    if (this.isOffice(actor)) return all;
    const mine = new Set(all.filter((row) => this.involves(row, actor.id)).map((row) => String(row.thread_id)));
    return all.filter((row) => mine.has(String(row.thread_id)));
  }

  private canOpen(rows: Row[], actor: AuthenticatedUser) {
    return this.isOffice(actor) || rows.some((row) => this.involves(row, actor.id));
  }

  /** The latest person in the thread who is not `userId`. */
  private otherParty(rows: Row[], userId: string): string | null {
    const sorted = [...rows].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    for (const row of sorted) {
      if (row.sender_id && row.sender_id !== userId) return String(row.sender_id);
      if (row.receiver_id && row.receiver_id !== userId) return String(row.receiver_id);
    }
    return null;
  }

  private async ownTeacherIds(actor: AuthenticatedUser): Promise<Set<string>> {
    const studentIds = actor.role === Role.STUDENT ? [actor.id] : actor.role === Role.PARENT ? await this.childIds(actor.id) : [];
    if (!studentIds.length) return new Set();
    const rows = await this.prisma.user.findMany({ where: { id: { in: studentIds } }, select: { classId: true } });
    return classTeacherIds(this.prisma, [...new Set(rows.flatMap((row) => (row.classId ? [row.classId] : [])))]);
  }

  private async childIds(parentId: string): Promise<string[]> {
    const rows = await this.prisma.appRecord.findMany({ where: { sourceTable: 'public.parent_students' } });
    return rows
      .map((row) => row.payload as Record<string, unknown>)
      .filter((row) => row['parent_id'] === parentId)
      .map((row) => String(row['student_id']));
  }

  private threadRows(threadId: string) {
    return this.data.findMany('messages', [{ column: 'thread_id', operator: 'eq', value: threadId }]);
  }

  /** The non-staff person in a thread — who a staff reply is for. */
  private async familyMember(rows: Row[]): Promise<string | null> {
    const ids = [...new Set(rows.flatMap((row) => [row.sender_id, row.receiver_id]).filter(Boolean).map(String))];
    const family = await this.prisma.user.findFirst({
      where: { id: { in: ids }, role: { in: [Role.STUDENT, Role.PARENT] } },
      select: { id: true },
    });
    return family?.id ?? null;
  }

  private involves(row: Row, userId: string) {
    return row.sender_id === userId || row.receiver_id === userId;
  }

  private isOffice(actor: AuthenticatedUser) {
    return (OFFICE_ROLES as string[]).includes(actor.role);
  }

  private isStaff(actor: AuthenticatedUser) {
    return (
      actor.role === Role.SUPER_ADMIN ||
      actor.role === Role.ADMIN ||
      actor.role === Role.TEACHER ||
      actor.role === Role.STAFF
    );
  }

  private async view(rows: Row[]): Promise<MessageView[]> {
    const senders = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(rows.flatMap((row) => [row.sender_id, row.receiver_id]).filter(Boolean).map(String))] } },
      select: { id: true, fullName: true },
    });
    const name = new Map(senders.map((user) => [user.id, user.fullName]));
    return rows.map((row) => ({
      id: String(row.id),
      thread_id: String(row.thread_id),
      sender_id: String(row.sender_id),
      sender_name: name.get(String(row.sender_id)) ?? null,
      receiver_id: row.receiver_id ? String(row.receiver_id) : null,
      receiver_name: row.receiver_id ? name.get(String(row.receiver_id)) ?? null : null,
      body: String(row.body ?? ''),
      is_read: Boolean(row.is_read),
      created_at: String(row.created_at ?? ''),
    }));
  }
}
