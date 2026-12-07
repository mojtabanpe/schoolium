import { ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  AttachmentOwnerType,
  MaterialAudience,
  Role,
} from '../../generated/prisma/enums';
import { AttachmentsService } from '../attachments/attachments.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { MATERIALS_PERMISSION, MaterialsService } from './materials.service';

const teacher = {
  id: 't1',
  role: Role.TEACHER,
  permissions: [MATERIALS_PERMISSION],
} as AuthenticatedUser;
const otherTeacher = {
  id: 't2',
  role: Role.TEACHER,
  permissions: [MATERIALS_PERMISSION],
} as AuthenticatedUser;
const student = {
  id: 's1',
  role: Role.STUDENT,
  permissions: [],
} as AuthenticatedUser;
const admin = {
  id: 'a1',
  role: Role.ADMIN,
  permissions: [MATERIALS_PERMISSION],
} as AuthenticatedUser;

describe('MaterialsService', () => {
  let service: MaterialsService;
  let prisma: Record<string, Record<string, jest.Mock>>;

  beforeEach(async () => {
    prisma = {
      courseMaterial: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'm1' }),
        update: jest.fn().mockResolvedValue({ id: 'm1' }),
        delete: jest.fn().mockResolvedValue({ id: 'm1' }),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([{ classId: 'c1' }]),
      },
      classSubject: {
        findMany: jest.fn().mockResolvedValue([{ subjectId: 'sub1' }]),
      },
      appRecord: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue({ payload: { name: 'ریاضی' } }),
      },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MaterialsService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: AttachmentsService,
          useValue: {
            listMany: jest.fn().mockResolvedValue(new Map()),
            removeAll: jest.fn(),
          },
        },
      ],
    }).compile();
    service = module.get(MaterialsService);
  });

  it('shows a student the public repository plus only their own classes', async () => {
    await service.list(student);
    const { where } = prisma['courseMaterial']['findMany'].mock.calls[0][0];
    expect(where.OR).toEqual([
      { audience: MaterialAudience.PUBLIC },
      { audience: MaterialAudience.CLASS, classIds: { hasSome: ['c1'] } },
    ]);
  });

  it('does not scope the office, which owns the repository', async () => {
    await service.list(admin);
    expect(
      prisma['courseMaterial']['findMany'].mock.calls[0][0].where.OR,
    ).toBeUndefined();
  });

  it('narrows a teacher to the subjects they teach, plus their own uploads', async () => {
    await service.list(teacher);
    expect(
      prisma['courseMaterial']['findMany'].mock.calls[0][0].where.OR,
    ).toEqual([{ subjectId: { in: ['sub1'] } }, { uploadedById: 't1' }]);
  });

  it('refuses a teacher a file by id from a subject they do not teach', async () => {
    prisma['courseMaterial']['findUnique'].mockResolvedValue({
      id: 'm9',
      uploadedById: 't2',
      subjectId: 'sub9',
      audience: MaterialAudience.PUBLIC,
      classIds: [],
    });
    await expect(service.attachmentAccess('m9', teacher)).resolves.toEqual({
      read: false,
      write: false,
    });

    prisma['courseMaterial']['findUnique'].mockResolvedValue({
      id: 'm1',
      uploadedById: 't2',
      subjectId: 'sub1',
      audience: MaterialAudience.PUBLIC,
      classIds: [],
    });
    await expect(
      service.attachmentAccess('m1', teacher),
    ).resolves.toMatchObject({ read: true });
  });

  it('refuses a class shelf with no class', async () => {
    await expect(
      service.create(
        { title: 'جزوه', audience: MaterialAudience.CLASS },
        teacher,
      ),
    ).rejects.toThrow();
  });

  it('shares a class material with every class ticked, once each', async () => {
    await service.create(
      {
        title: 'جزوه',
        audience: MaterialAudience.CLASS,
        classIds: ['c1', ' c2 ', 'c1', ''],
      },
      teacher,
    );
    expect(
      prisma['courseMaterial']['create'].mock.calls[0][0].data.classIds,
    ).toEqual(['c1', 'c2']);
  });

  it('stores the subject name beside its id, so a rename cannot blank the listing', async () => {
    await service.create(
      { title: 'جزوه', audience: MaterialAudience.PUBLIC, subjectId: 'sub1' },
      teacher,
    );
    expect(
      prisma['courseMaterial']['create'].mock.calls[0][0].data,
    ).toMatchObject({
      subjectId: 'sub1',
      subjectName: 'ریاضی',
    });
  });

  it('lets a teacher edit only what they uploaded', async () => {
    prisma['courseMaterial']['findUnique'].mockResolvedValue({
      id: 'm1',
      uploadedById: 't1',
      audience: MaterialAudience.PUBLIC,
      classIds: [],
    });
    await expect(
      service.update('m1', { title: 'تازه' }, teacher),
    ).resolves.toBeDefined();
    await expect(
      service.update('m1', { title: 'تازه' }, otherTeacher),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('opens a file by id only to someone the listing would have shown it to', async () => {
    prisma['courseMaterial']['findUnique'].mockResolvedValue({
      id: 'm1',
      uploadedById: 't1',
      audience: MaterialAudience.CLASS,
      classIds: ['c9'],
    });
    // The student is in c1, not c9 — guessing the id must not open the file.
    await expect(service.attachmentAccess('m1', student)).resolves.toEqual({
      read: false,
      write: false,
    });

    // Shared with several classes, one of them the student's.
    prisma['courseMaterial']['findUnique'].mockResolvedValue({
      id: 'm3',
      uploadedById: 't1',
      audience: MaterialAudience.CLASS,
      classIds: ['c9', 'c1'],
    });
    await expect(service.attachmentAccess('m3', student)).resolves.toEqual({
      read: true,
      write: false,
    });

    prisma['courseMaterial']['findUnique'].mockResolvedValue({
      id: 'm2',
      uploadedById: 't1',
      audience: MaterialAudience.PUBLIC,
      classIds: [],
    });
    await expect(service.attachmentAccess('m2', student)).resolves.toEqual({
      read: true,
      write: false,
    });
  });

  it('takes the files with it when a material is deleted', async () => {
    prisma['courseMaterial']['findUnique'].mockResolvedValue({
      id: 'm1',
      uploadedById: 't1',
    });
    const attachments = service['attachments'] as unknown as {
      removeAll: jest.Mock;
    };
    await service.remove('m1', teacher);
    expect(attachments.removeAll).toHaveBeenCalledWith(
      AttachmentOwnerType.COURSE_MATERIAL,
      'm1',
    );
    expect(prisma['courseMaterial']['delete']).toHaveBeenCalled();
  });
});
