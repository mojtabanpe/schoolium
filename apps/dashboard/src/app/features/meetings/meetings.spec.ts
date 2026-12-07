import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';
import { RoomkitService } from '../../core/services/roomkit.service';
import { AcademicsApi, type ClassSubject } from '../academics/academics-api';
import { AttendanceApi } from '../attendance/attendance-api';
import { Meetings } from './meetings';

const catalogue = [
  { id: 'math', name: 'ریاضی', code: null },
  { id: 'history', name: 'تاریخ', code: null },
  { id: 'chemistry', name: 'شیمی', code: null },
];

function row(classId: string, subjectId: string): ClassSubject {
  return {
    id: classId + '-' + subjectId,
    classId,
    subjectId,
    subjectName: null,
    teacherId: null,
    weeklyHours: null,
    note: null,
    teacher: null,
  };
}

describe('online class lesson picker', () => {
  let meetings: Meetings;
  const curriculum = vi.fn<(classId: string) => Promise<ClassSubject[]>>();

  beforeEach(() => {
    curriculum.mockReset().mockImplementation(async (classId) => {
      if (classId === 'science') return [row(classId, 'math')];
      if (classId === 'humanities') return [row(classId, 'history')];
      if (classId === 'unavailable')
        throw new Error('Could not load curriculum');
      return [];
    });
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { isSuperAdmin: () => false } },
        { provide: AcademicsApi, useValue: { curriculum } },
        { provide: AttendanceApi, useValue: {} },
        { provide: DatabaseService, useValue: {} },
        { provide: RoomkitService, useValue: {} },
      ],
    });
    meetings = TestBed.runInInjectionContext(() => new Meetings());
    meetings['subjects'].set(catalogue);
    meetings['openModal']();
  });

  it('offers only the selected class lessons and clears the lesson when switching classes', async () => {
    expect(meetings['formSubjects']()).toEqual([]);
    await meetings['toggleClass']('science');
    expect(curriculum).toHaveBeenCalledWith('science');
    expect(meetings['formSubjects']()).toEqual([catalogue[0]]);
    await meetings['onSubjectChange']('math');

    await meetings['toggleClass']('science');
    expect(meetings['mForm'].subjectId).toBe('');
    expect(meetings['formSubjects']()).toEqual([]);

    await meetings['toggleClass']('humanities');
    expect(meetings['formSubjects']()).toEqual([catalogue[1]]);
  });

  it('never adds the full catalogue for missing or failed curricula in a merged class', async () => {
    await meetings['toggleClass']('missing');
    expect(meetings['formSubjects']()).toEqual([]);
    await meetings['toggleClass']('science');
    await meetings['toggleClass']('humanities');
    await meetings['toggleClass']('unavailable');
    expect(meetings['subjectsScoped']()).toBe(false);
    expect(meetings['formSubjects']()).toHaveLength(2);
    expect(meetings['formSubjects']()).toEqual(
      expect.arrayContaining(catalogue.slice(0, 2)),
    );
  });

  it('clears the options while loading and ignores the response from a previously selected class', async () => {
    let finishOldRequest!: (rows: ClassSubject[]) => void;
    const oldResponse = new Promise<ClassSubject[]>((resolve) => {
      finishOldRequest = resolve;
    });
    curriculum.mockImplementation((classId) =>
      classId === 'science'
        ? oldResponse
        : Promise.resolve([row(classId, 'history')]),
    );

    const oldSelection = meetings['toggleClass']('science');
    expect(meetings['pickersLoading']()).toBe(true);
    expect(meetings['formSubjects']()).toEqual([]);
    await meetings['toggleClass']('science');

    await meetings['toggleClass']('humanities');
    finishOldRequest([row('science', 'math')]);
    await oldSelection;

    expect(meetings['formSubjects']()).toEqual([catalogue[1]]);
    expect(meetings['pickersLoading']()).toBe(false);
  });
});
