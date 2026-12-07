import type { PrismaService } from '../prisma/prisma.service';
import { teacherClassIds, teachingPairs } from './teaching-scope';

describe('teaching scope', () => {
  // t1 is homeroom teacher of 10-A, teaches maths in 10-B by the curriculum and
  // covers a period in 10-C on the timetable; 10-D is someone else's entirely.
  const prisma = {
    appRecord: {
      findMany: jest.fn().mockResolvedValue([
        { sourceId: '10a', payload: { teacher_id: 't1' } },
        { sourceId: '10b', payload: { teacher_id: 't2' } },
        { sourceId: '10c', payload: { teacher_id: null } },
        { sourceId: '10d', payload: { teacher_id: 't2' } },
      ]),
    },
    classSubject: { findMany: jest.fn().mockResolvedValue([{ classId: '10b', subjectId: 'math' }]) },
    weeklyScheduleEntry: { findMany: jest.fn().mockResolvedValue([{ classId: '10c' }]) },
  } as unknown as PrismaService;

  it('finds a teacher\'s classes by homeroom, curriculum or timetable', async () => {
    expect([...(await teacherClassIds(prisma, 't1'))].sort()).toEqual(['10a', '10b', '10c']);
  });

  it('keeps marks to the curriculum alone', async () => {
    expect([...(await teachingPairs(prisma, 't1'))]).toEqual(['10b:math']);
  });
});
