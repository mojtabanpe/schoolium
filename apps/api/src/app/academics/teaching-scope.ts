import type { PrismaService } from '../prisma/prisma.service';

/** The key a grade, an exam or an assignment is checked against. */
export function teachingKey(classId: unknown, subjectId: unknown): string {
  return `${String(classId ?? '')}:${String(subjectId ?? '')}`;
}

/**
 * Every (class, subject) a teacher teaches, as `teachingKey`s. The class
 * curriculum (P9-9) is the one place that answers "who teaches this subject to
 * this class", so it is the whole rule: a teacher sees and writes marks only
 * there (P10-5). A timetable cell is deliberately not enough — covering a
 * colleague's lesson for a week does not open their gradebook.
 */
export async function teachingPairs(prisma: PrismaService, teacherId: string): Promise<Set<string>> {
  const rows = await prisma.classSubject.findMany({
    where: { teacherId },
    select: { classId: true, subjectId: true },
  });
  return new Set(rows.map((row) => teachingKey(row.classId, row.subjectId)));
}

/**
 * Every class a teacher teaches in, by any of the three records that say so: the
 * class's homeroom teacher (`classes.teacher_id`), a timetable cell naming them, or
 * the curriculum. This is the class list for roll-call, the lesson repository and
 * the class pickers; marks stay with `teachingPairs`, which is narrower on purpose.
 * Homeroom alone used to be the rule, and a subject teacher who is nobody's homeroom
 * teacher found an empty class list at roll-call.
 */
export async function teacherClassIds(prisma: PrismaService, teacherId: string): Promise<Set<string>> {
  const [classes, timetable, curriculum] = await Promise.all([
    prisma.appRecord.findMany({ where: { sourceTable: 'public.classes' }, select: { sourceId: true, payload: true } }),
    prisma.weeklyScheduleEntry.findMany({ where: { teacherId }, select: { classId: true } }),
    prisma.classSubject.findMany({ where: { teacherId }, select: { classId: true } }),
  ]);
  return new Set([
    ...classes
      .filter((row) => (row.payload as Record<string, unknown>)['teacher_id'] === teacherId)
      .map((row) => row.sourceId),
    ...timetable.map((row) => row.classId),
    ...curriculum.map((row) => row.classId),
  ]);
}

/**
 * Every teacher who stands in front of these classes, by the same three records
 * `teacherClassIds` reads, from the other end: the homeroom teacher, a timetable cell
 * and the curriculum. This is who a family may address — a student's suggestion goes
 * to their own teachers and to the office, not to the whole staff room.
 */
export async function classTeacherIds(
  prisma: PrismaService,
  classIds: string[],
): Promise<Set<string>> {
  if (!classIds.length) return new Set();
  const [classes, timetable, curriculum] = await Promise.all([
    prisma.appRecord.findMany({
      where: { sourceTable: 'public.classes', sourceId: { in: classIds } },
      select: { payload: true },
    }),
    prisma.weeklyScheduleEntry.findMany({
      where: { classId: { in: classIds } },
      select: { teacherId: true },
    }),
    prisma.classSubject.findMany({
      where: { classId: { in: classIds } },
      select: { teacherId: true },
    }),
  ]);
  const ids = [
    ...classes.map((row) => (row.payload as Record<string, unknown>)['teacher_id']),
    ...timetable.map((row) => row.teacherId),
    ...curriculum.map((row) => row.teacherId),
  ];
  return new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0));
}
