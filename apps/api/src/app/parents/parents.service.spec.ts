import { compare } from 'bcryptjs';
import { Test, TestingModule } from '@nestjs/testing';
import { Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { normalizeMobile, normalizeNationalId, ParentsService } from './parents.service';

const actor = { id: 'admin-1', role: Role.ADMIN, permissions: ['manage_students'] } as AuthenticatedUser;

const students = [
  { id: 's1', username: '0012345678', fullName: 'سارا احمدی', studentProfile: null },
  // imported from the old system with its leading zeros gone
  { id: 's2', username: '23456789', fullName: 'علی احمدی', studentProfile: null },
  { id: 's3', username: 'reza', fullName: 'رضا کریمی', studentProfile: { nationalId: '1234567891' } },
];

describe('ParentsService', () => {
  let service: ParentsService;
  let prisma: Record<string, Record<string, jest.Mock>> & { $transaction: jest.Mock };
  let accounts: { id: string; username: string; phone: string | null; role: Role; fullName: string }[];
  let links: { sourceId: string; payload: Record<string, unknown> }[];

  beforeEach(async () => {
    accounts = [];
    links = [];
    prisma = {
      user: {
        findMany: jest.fn().mockImplementation(({ where }) =>
          Promise.resolve(where.role === Role.STUDENT ? students : accounts),
        ),
        findFirst: jest.fn().mockResolvedValue({ id: 's1' }),
        create: jest.fn().mockImplementation(({ data }) => data),
        update: jest.fn().mockImplementation(({ data }) => data),
      },
      appRecord: {
        findMany: jest.fn().mockImplementation(() => Promise.resolve(links)),
        create: jest.fn().mockImplementation(({ data }) => data),
        deleteMany: jest.fn(),
      },
      studentProfile: { upsert: jest.fn() },
      auditLog: { create: jest.fn() },
      $transaction: jest.fn().mockResolvedValue([]),
    } as never;
    const module: TestingModule = await Test.createTestingModule({
      providers: [ParentsService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get(ParentsService);
  });

  const row = (line: number, fields: Record<string, string>) => ({
    line,
    studentNationalId: '0012345678',
    relation: 'پدر',
    fullName: 'محمد احمدی',
    mobile: '09121234567',
    parentNationalId: '0098765432',
    ...fields,
  });

  it('normalises national ids and mobiles the way spreadsheets mangle them', () => {
    expect(normalizeNationalId('12345678')).toBe('0012345678');
    expect(normalizeNationalId('۰۰۱۲۳۴۵۶۷۸')).toBe('0012345678');
    expect(normalizeNationalId('12345')).toBeNull();
    expect(normalizeMobile('9121234567')).toBe('09121234567');
    expect(normalizeMobile('+98 912 123 4567')).toBe('09121234567');
    expect(normalizeMobile('۰۹۱۲-۱۲۳-۴۵۶۷')).toBe('09121234567');
    expect(normalizeMobile('02112345678')).toBeNull();
  });

  it('previews one account per family and links its second child to it', async () => {
    const { results, summary } = await service.importRows(
      [row(2, {}), row(3, { studentNationalId: '23456789' })],
      false,
      actor,
    );
    expect(results.map((r) => r.outcome)).toEqual(['create', 'link']);
    expect(results[1].message).toContain('ردیف 2');
    expect(summary).toEqual({ create: 1, link: 1, exists: 0, error: 0 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(results[0].password).toBeUndefined();
  });

  it('finds a student by the national id on their file when the username is not one', async () => {
    const { results } = await service.importRows([row(2, { studentNationalId: '1234567891' })], false, actor);
    expect(results[0]).toMatchObject({ outcome: 'create', studentId: 's3' });
  });

  it('reports bad cells per row instead of failing the file', async () => {
    const { results } = await service.importRows(
      [
        row(2, { studentNationalId: '999' }),
        row(3, { studentNationalId: '0099999999' }),
        row(4, { relation: 'عمو' }),
        row(5, { mobile: '123' }),
        row(6, { parentNationalId: 'short' }),
        row(7, { fullName: ' ' }),
      ],
      false,
      actor,
    );
    expect(results.every((r) => r.outcome === 'error')).toBe(true);
    expect(results.map((r) => r.message)).toEqual([
      'کد ملی دانش‌آموز نامعتبر است',
      'دانش‌آموزی با این کد ملی پیدا نشد',
      'نسبت باید «پدر»، «مادر» یا «سرپرست» باشد',
      'شماره موبایل نامعتبر است؛ مثل ۰۹۱۲۱۲۳۴۵۶۷',
      'کد ملی ولی نامعتبر یا خالی است',
      'نام ولی خالی است',
    ]);
  });

  it('refuses a repeated row and a second father for the same child', async () => {
    const { results } = await service.importRows(
      [row(2, {}), row(3, {}), row(4, { mobile: '09351112233', parentNationalId: '0077777777' })],
      false,
      actor,
    );
    expect(results.map((r) => r.outcome)).toEqual(['create', 'error', 'error']);
    expect(results[1].message).toBe('تکرار ردیف 2');
    expect(results[2].message).toContain('پدر دیگری');
  });

  it('never turns a staff or student login into a parent', async () => {
    accounts = [{ id: 't1', username: '09121234567', phone: null, role: Role.TEACHER, fullName: 'معلم' }];
    const { results } = await service.importRows([row(2, {})], true, actor);
    expect(results[0]).toMatchObject({ outcome: 'error', message: 'این کد ملی یا موبایل متعلق به حسابی است که ولی نیست' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('links an existing national-id parent without resetting their password', async () => {
    accounts = [{ id: 'p1', username: '0098765432', phone: '09121234567', role: Role.PARENT, fullName: 'محمد احمدی' }];
    links = [{ sourceId: 'l1', payload: { parent_id: 'p1', student_id: 's1' } }];
    const { results } = await service.importRows(
      [row(2, {}), row(3, { studentNationalId: '0023456789', fullName: 'نام دیگر' })],
      true,
      actor,
    );
    expect(results.map((r) => r.outcome)).toEqual(['exists', 'link']);
    expect(results[1].fullName).toBe('محمد احمدی');
    expect(prisma['user']['create']).not.toHaveBeenCalled();
    expect(prisma['user']['update']).not.toHaveBeenCalled();
    expect(prisma['appRecord']['create']).toHaveBeenCalledTimes(1);
    expect(prisma['appRecord']['create'].mock.calls[0][0].data.payload).toMatchObject({ parent_id: 'p1', student_id: 's2', relation: 'father' });
  });

  it('creates a national-id login and initial password while keeping the mobile for SMS', async () => {
    const { results } = await service.importRows(
      [row(2, { job: 'مهندس' }), row(3, { studentNationalId: '23456789' })],
      true,
      actor,
    );
    expect(results.map((r) => r.outcome)).toEqual(['create', 'link']);
    expect(results[0].password).toBe('0098765432');
    expect(results[1].password).toBeUndefined();
    const created = prisma['user']['create'].mock.calls[0][0].data;
    expect(created).toMatchObject({ username: '0098765432', phone: '09121234567', role: Role.PARENT, email: '0098765432@school.internal' });
    expect(await compare('0098765432', created.passwordHash)).toBe(true);
    // the second child is linked to the account the first row made
    const payloads = prisma['appRecord']['create'].mock.calls.map((call) => call[0].data.payload);
    expect(payloads.map((p) => p.parent_id)).toEqual([created.id, created.id]);
    expect(prisma['studentProfile']['upsert'].mock.calls[0][0].update).toEqual({
      fatherName: 'محمد احمدی',
      fatherPhone: '09121234567',
      fatherJob: 'مهندس',
    });
    expect(prisma['auditLog']['create']).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'parents.import', metadata: { create: 1, link: 1, exists: 0, error: 0 } }),
    }));
  }, 20_000);

  it('uses the national id as initial password even in an older sheet with a password column', async () => {
    const { results } = await service.importRows([row(2, { password: 'Family1234' })], true, actor);
    expect(results[0].password).toBe('0098765432');
  }, 10_000);

  it('converts a legacy mobile account even when the child is already linked', async () => {
    accounts = [{ id: 'p1', username: '09121234567', phone: '09121234567', role: Role.PARENT, fullName: 'محمد احمدی' }];
    links = [{ sourceId: 'l1', payload: { parent_id: 'p1', student_id: 's1' } }];
    const { results } = await service.importRows([row(2, {})], true, actor);
    expect(results[0]).toMatchObject({ outcome: 'exists', username: '0098765432', password: '0098765432' });
    expect(prisma['user']['create']).not.toHaveBeenCalled();
    const update = prisma['user']['update'].mock.calls[0][0];
    expect(update).toMatchObject({ where: { id: 'p1' }, data: { username: '0098765432', tokenVersion: { increment: 1 } } });
    expect(await compare('0098765432', update.data.passwordHash)).toBe(true);
    expect(prisma['appRecord']['create']).not.toHaveBeenCalled();
  });

  it('refuses a national id held by a student, and a mobile held by another national-id parent', async () => {
    accounts = [{ id: 's1', username: '0098765432', phone: null, role: Role.STUDENT, fullName: 'دانش‌آموز' }];
    expect((await service.importRows([row(2, {})], true, actor)).results[0].outcome).toBe('error');
    accounts = [{ id: 'p1', username: '0088888888', phone: '09121234567', role: Role.PARENT, fullName: 'ولی دیگر' }];
    expect((await service.importRows([row(2, {})], true, actor)).results[0].outcome).toBe('error');
    expect(prisma['user']['update']).not.toHaveBeenCalled();
  });

  it('does not mistake a ten-digit national id starting with 9 for a legacy mobile login', async () => {
    accounts = [{ id: 'p1', username: '9121234567', phone: '09121234567', role: Role.PARENT, fullName: 'ولی دیگر' }];
    const { results } = await service.importRows([row(2, {})], true, actor);
    expect(results[0].outcome).toBe('error');
    expect(prisma['user']['update']).not.toHaveBeenCalled();
  });

  it('rejects competing national ids for one legacy mobile in both preview and commit', async () => {
    accounts = [{ id: 'p1', username: '09121234567', phone: '09121234567', role: Role.PARENT, fullName: 'محمد احمدی' }];
    const rows = [row(2, {}), row(3, { studentNationalId: '23456789', parentNationalId: '0077777777' })];
    expect((await service.importRows(rows, false, actor)).results.map((r) => r.outcome)).toEqual(['link', 'error']);
    expect(prisma['user']['update']).not.toHaveBeenCalled();
    expect((await service.importRows(rows, true, actor)).results.map((r) => r.outcome)).toEqual(['link', 'error']);
    expect(prisma['user']['update']).toHaveBeenCalledTimes(1);
  });

  it('turns a failed write into that row\'s error', async () => {
    prisma.$transaction.mockRejectedValueOnce(new Error('boom'));
    const { results } = await service.importRows([row(2, {})], true, actor);
    expect(results[0]).toMatchObject({ outcome: 'error' });
    expect(results[0].password).toBeUndefined();
  }, 10_000);

  it('adds a parent from a student file by the student id, whatever their username', async () => {
    prisma['user']['findFirst'].mockResolvedValue({ id: 's3' });
    await expect(
      service.addToStudent('s3', { relation: 'mother', fullName: 'مریم کریمی', mobile: '09351112233', parentNationalId: '0098765432' }, actor),
    ).resolves.toMatchObject({ outcome: 'create', studentId: 's3', relation: 'mother' });
  }, 10_000);
});
