import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { DataService } from '../data/data.service';
import type { PrismaService } from '../prisma/prisma.service';
import { MessagesService } from './messages.service';

const parent = { id: 'p1', role: Role.PARENT } as AuthenticatedUser;
const otherParent = { id: 'p2', role: Role.PARENT } as AuthenticatedUser;
const teacher = { id: 't1', role: Role.TEACHER } as AuthenticatedUser;
const office = { id: 'st1', role: Role.STAFF } as AuthenticatedUser;
const admin = { id: 'a1', role: Role.ADMIN } as AuthenticatedUser;

describe('MessagesService', () => {
  let rows: Record<string, unknown>[];
  let inserted: Record<string, unknown>[];
  let deleted: string[];
  let service: MessagesService;

  beforeEach(() => {
    rows = [
      // p1 asked the school; the school answered p1
      { id: 'm1', thread_id: 'th1', sender_id: 'p1', receiver_id: null, body: 'سؤال', created_at: '2026-10-01T08:00:00Z' },
      { id: 'm2', thread_id: 'th1', sender_id: 't1', receiver_id: 'p1', body: 'پاسخ', created_at: '2026-10-01T09:00:00Z' },
      // p2's own conversation
      { id: 'm3', thread_id: 'th2', sender_id: 'p2', receiver_id: null, body: 'دیگر', created_at: '2026-10-02T08:00:00Z' },
    ];
    inserted = [];
    deleted = [];
    const data = {
      findOne: jest.fn().mockImplementation((_table: string, filters: { column: string; value: unknown }[]) =>
        Promise.resolve(rows.find((row) => row[filters[0].column] === filters[0].value) ?? null),
      ),
      deleteOne: jest.fn().mockImplementation((_table: string, id: string) => {
        deleted.push(id);
        rows = rows.filter((row) => row.id !== id);
        return Promise.resolve();
      }),
      findMany: jest.fn().mockImplementation((_table: string, filters: { column: string; value: unknown }[]) =>
        Promise.resolve(filters.length ? rows.filter((row) => row[filters[0].column] === filters[0].value) : rows),
      ),
      insertOne: jest.fn().mockImplementation((_table: string, value: Record<string, unknown>) => {
        const row = { id: `new${inserted.length}`, created_at: '2026-10-03T00:00:00Z', ...value };
        inserted.push(row);
        return Promise.resolve(row);
      }),
    };
    const prisma = {
      user: {
        findMany: jest.fn().mockResolvedValue([{ id: 'p1', fullName: 'ولی' }, { id: 't1', fullName: 'معلم' }]),
        findFirst: jest.fn().mockImplementation(({ where }: { where: { id: { in: string[] } } }) =>
          Promise.resolve(where.id.in.includes('p1') ? { id: 'p1' } : null),
        ),
      },
      appRecord: { findMany: jest.fn().mockResolvedValue([]) },
      weeklyScheduleEntry: { findMany: jest.fn().mockResolvedValue([]) },
      classSubject: { findMany: jest.fn().mockResolvedValue([]) },
    };
    service = new MessagesService(data as unknown as DataService, prisma as unknown as PrismaService);
  });

  it('shows a parent every message of their threads — the school’s replies included', async () => {
    const threads = await service.threads(parent);
    expect(threads.map((t) => t.thread_id)).toEqual(['th1']);
    // the newest message of the thread is the reply, which the parent did not send
    expect(threads[0].body).toBe('پاسخ');
    expect((await service.thread('th1', parent)).map((m) => m.id)).toEqual(['m1', 'm2']);
  });

  it('never shows a family someone else’s thread', async () => {
    expect((await service.threads(otherParent)).map((t) => t.thread_id)).toEqual(['th2']);
    await expect(service.thread('th1', otherParent)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.send('x', 'th1', undefined, otherParent)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('shows the office every thread, and a teacher only the ones they are in', async () => {
    expect((await service.threads(office)).map((t) => t.thread_id).sort()).toEqual(['th1', 'th2']);
    expect((await service.threads(teacher)).map((t) => t.thread_id)).toEqual(['th1']);
    await expect(service.thread('th2', teacher)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('addresses a staff reply to the family member of the thread', async () => {
    await service.send('  دوباره پاسخ  ', 'th1', undefined, teacher);
    expect(inserted[0]).toMatchObject({ thread_id: 'th1', sender_id: 't1', receiver_id: 'p1', body: 'دوباره پاسخ' });
  });

  it('starts a new thread to the school when a family writes without one', async () => {
    const message = await service.send('سلام', undefined, undefined, parent);
    expect(inserted[0]).toMatchObject({ sender_id: 'p1', receiver_id: null });
    expect(message.thread_id).not.toBe('th1');
  });

  it('addresses a new message to the person picked, and only to someone the sender may write to', async () => {
    await service.send('سلام', undefined, 't1', parent);
    expect(inserted[0]).toMatchObject({ sender_id: 'p1', receiver_id: 't1' });
    await expect(service.send('سلام', undefined, 'stranger', parent)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('makes staff pick a recipient for a new message', async () => {
    await expect(service.send('سلام', undefined, undefined, office)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lets the office delete one message, and the whole conversation', async () => {
    await service.remove('m1', admin);
    expect(deleted).toEqual(['m1']);
    expect((await service.thread('th1', admin)).map((m) => m.id)).toEqual(['m2']);

    await service.removeThread('th2', admin);
    expect(deleted).toEqual(['m1', 'm3']);
    await expect(service.thread('th2', admin)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses a deletion by anyone but a school admin — STAFF, a teacher and the family alike', async () => {
    // STAFF reads every thread so the office can answer one; erasing one is not theirs.
    await expect(service.remove('m1', office)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.remove('m1', teacher)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.remove('m1', parent)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.removeThread('th1', office)).rejects.toBeInstanceOf(ForbiddenException);
    expect(deleted).toEqual([]);
  });

  it('refuses a message or a thread that does not exist', async () => {
    await expect(service.remove('nope', admin)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.removeThread('nope', admin)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses a thread that does not exist', async () => {
    await expect(service.thread('nope', teacher)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.send('x', 'nope', undefined, parent)).rejects.toBeInstanceOf(NotFoundException);
  });
});
