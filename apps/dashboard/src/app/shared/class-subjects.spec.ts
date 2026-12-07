import { TestBed } from '@angular/core/testing';
import { vi, type Mock } from 'vitest';
import type { Profile, Subject } from '@schoolium/models';
import { AcademicsApi, type ClassSubject } from '../features/academics/academics-api';
import { ClassSubjectsService } from './class-subjects';

const catalogue: Subject[] = [
  { id: 'sub1', name: 'ریاضی', code: null },
  { id: 'sub2', name: 'تاریخ', code: null },
  { id: 'sub3', name: 'ورزش', code: null },
];

const row = (subjectId: string, extra: Partial<ClassSubject> = {}): ClassSubject => ({
  id: `cs-${subjectId}`,
  classId: 'c1',
  subjectId,
  subjectName: null,
  teacherId: null,
  weeklyHours: null,
  note: null,
  teacher: null,
  ...extra,
});

describe('ClassSubjectsService', () => {
  let service: ClassSubjectsService;
  let curriculum: Mock;

  beforeEach(() => {
    curriculum = vi.fn().mockResolvedValue([row('sub1'), row('sub3')]);
    TestBed.configureTestingModule({
      providers: [ClassSubjectsService, { provide: AcademicsApi, useValue: { curriculum } }],
    });
    service = TestBed.inject(ClassSubjectsService);
  });

  it('offers only the subjects the class studies', async () => {
    const { subjects, scoped } = await service.subjectsFor('c1', catalogue);
    expect(scoped).toBe(true);
    expect(subjects.map((item) => item.id)).toEqual(['sub1', 'sub3']);
  });

  // The important one: narrowing to nothing would make it impossible to record a
  // grade in a school that has not filled in any curriculum yet.
  it('falls back to the whole catalogue when the class has no curriculum', async () => {
    curriculum.mockResolvedValue([]);
    const { subjects, scoped } = await service.subjectsFor('c1', catalogue);
    expect(scoped).toBe(false);
    expect(subjects).toEqual(catalogue);
  });

  it('falls back when the curriculum cannot be read at all', async () => {
    curriculum.mockRejectedValue(new Error('403'));
    await expect(service.subjectsFor('c1', catalogue)).resolves.toMatchObject({ scoped: false });
  });

  it('keeps the name recorded on the row for a subject that left the catalogue', async () => {
    curriculum.mockResolvedValue([row('gone', { subjectName: 'زبان' })]);
    const { subjects } = await service.subjectsFor('c1', catalogue);
    expect(subjects).toEqual([{ id: 'gone', name: 'زبان', code: null }]);
  });

  it('reads one class once, and again after that class is edited', async () => {
    await service.subjectsFor('c1', catalogue);
    await service.subjectsFor('c1', catalogue);
    expect(curriculum).toHaveBeenCalledTimes(1);

    service.forget('c1');
    await service.subjectsFor('c1', catalogue);
    expect(curriculum).toHaveBeenCalledTimes(2);
  });

  it('answers who teaches a subject in a class', async () => {
    curriculum.mockResolvedValue([row('sub1', { teacherId: 't9' }), row('sub3')]);
    await expect(service.teacherFor('c1', 'sub1')).resolves.toBe('t9');
    await expect(service.teacherFor('c1', 'sub3')).resolves.toBeNull();
    await expect(service.teacherFor('c1', 'nope')).resolves.toBeNull();
  });

  describe('teachersForClasses', () => {
    const teacher = (id: string, full_name: string): Profile => ({
      id,
      full_name,
      username: null,
      phone: null,
      avatar_url: null,
      class_id: null,
      role: 'teacher',
      is_active: true,
      created_at: '',
    });
    const teachersCatalogue = [
      teacher('t1', 'احمدی'),
      teacher('t2', 'بهرامی'),
      teacher('t3', 'کریمی'),
    ];

    it('offers only the teachers assigned to the picked class (plus homeroom teacher)', async () => {
      curriculum.mockResolvedValue([
        row('sub1', { teacherId: 't1' }),
        row('sub3', { teacherId: null }),
      ]);
      const { teachers, scoped } = await service.teachersForClasses(
        ['c1'],
        teachersCatalogue,
        new Map([['c1', 't3']]),
      );
      expect(scoped).toBe(true);
      expect(teachers.map((item) => item.id)).toEqual(['t1', 't3']);
    });

    it('falls back to the whole teacher list when a picked class has no curriculum teachers', async () => {
      curriculum.mockResolvedValue([row('sub1', { teacherId: null })]);
      const { teachers, scoped } = await service.teachersForClasses(
        ['c1'],
        teachersCatalogue,
        new Map([['c1', 't3']]),
      );
      expect(scoped).toBe(false);
      expect(teachers).toEqual(teachersCatalogue);
    });

    it('unions teachers across multiple picked classes', async () => {
      curriculum.mockImplementation(async (classId: string) =>
        classId === 'c1'
          ? [row('sub1', { classId: 'c1', teacherId: 't1' })]
          : [row('sub2', { classId: 'c2', teacherId: 't2' })],
      );
      const { teachers, scoped } = await service.teachersForClasses(
        ['c1', 'c2'],
        teachersCatalogue,
      );
      expect(scoped).toBe(true);
      expect(teachers.map((item) => item.id)).toEqual(['t1', 't2']);
    });
  });

  describe('scopedSubjectsForClasses', () => {
    it('unions subjects across scoped classes without adding full catalogue when another class has no curriculum', async () => {
      curriculum.mockImplementation(async (classId: string) => {
        if (classId === 'c1') return [row('sub1', { classId: 'c1' })];
        if (classId === 'c2') return [row('sub3', { classId: 'c2' })];
        return [];
      });

      const bothScoped = await service.scopedSubjectsForClasses(['c1', 'c2'], catalogue);
      expect(bothScoped.scoped).toBe(true);
      expect(bothScoped.hasScoped).toBe(true);
      expect(bothScoped.subjects.map((s) => s.id)).toEqual(['sub1', 'sub3']);

      const mixed = await service.scopedSubjectsForClasses(['c1', 'empty'], catalogue);
      expect(mixed.scoped).toBe(false);
      expect(mixed.hasScoped).toBe(true);
      expect(mixed.subjects.map((s) => s.id)).toEqual(['sub1']);
    });

    it('falls back to the full catalogue only when no selected class has a curriculum', async () => {
      curriculum.mockResolvedValue([]);
      const res = await service.scopedSubjectsForClasses(['empty'], catalogue);
      expect(res.scoped).toBe(false);
      expect(res.hasScoped).toBe(false);
      expect(res.subjects.map((s) => s.id).sort()).toEqual(['sub1', 'sub2', 'sub3']);
    });
  });
});
