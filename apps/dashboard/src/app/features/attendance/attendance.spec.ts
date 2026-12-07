import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';
import { TeacherClassesService } from '../../shared/teacher-classes';
import { AttendanceApi, type AbsenceExcuse, type AttendanceReportResponse } from './attendance-api';
import { AttendancePage, buildAttendanceReportCsv, iranWeekStart } from './attendance';

describe('deleting attendance excuses', () => {
  let page: AttendancePage;
  let role: string;
  let permitted: boolean;
  const api = {
    deleteExcuse: vi.fn(),
    excuses: vi.fn(),
    sessions: vi.fn(),
    analytics: vi.fn(),
  };
  const excuse = (status: AbsenceExcuse['status']): AbsenceExcuse => ({
    id: 'e1', status, reason: 'آزمایشی', attachments: [], decisionNote: null,
    record: { id: 'r1' } as AbsenceExcuse['record'],
  });

  beforeEach(() => {
    vi.resetAllMocks();
    role = 'admin';
    permitted = true;
    api.excuses.mockResolvedValue([]);
    api.sessions.mockResolvedValue([]);
    api.analytics.mockResolvedValue({ groups: [], atRisk: [] });
    TestBed.configureTestingModule({ providers: [
      { provide: AttendanceApi, useValue: api },
      { provide: DatabaseService, useValue: {} },
      { provide: TeacherClassesService, useValue: {} },
      { provide: AuthService, useValue: {
        isSuperAdmin: () => role === 'super_admin',
        isAdmin: () => role === 'admin',
        isStaff: () => role === 'staff',
        isTeacher: () => role === 'teacher',
        hasPermission: () => permitted,
      } },
    ] });
    page = TestBed.runInInjectionContext(() => new AttendancePage());
  });

  it.each(['staff', 'teacher', 'parent', 'student'])('does not allow %s to delete even with attendance permission', async (value) => {
    role = value;
    await page['deleteExcuse'](excuse('PENDING'));
    expect(page['canDeleteExcuse']()).toBe(false);
    expect(api.deleteExcuse).not.toHaveBeenCalled();
  });

  it('requires attendance permission for an administrator', async () => {
    permitted = false;
    await page['deleteExcuse'](excuse('PENDING'));
    expect(api.deleteExcuse).not.toHaveBeenCalled();
  });

  it('does not send deletion on opening or cancelling confirmation', () => {
    page['startDeleteExcuse'](excuse('PENDING'));
    expect(page['deletingExcuse']()).toBe('e1');
    page['deletingExcuse'].set(null);
    expect(api.deleteExcuse).not.toHaveBeenCalled();
  });

  it('requires an explicit replacement for an approved excuse and refreshes after deleting', async () => {
    const row = excuse('APPROVED');
    page['startDeleteExcuse'](row);
    await page['deleteExcuse'](row);
    expect(api.deleteExcuse).not.toHaveBeenCalled();
    page['restoreExcuseStatus'] = 'LATE';
    await page['deleteExcuse'](row);
    expect(api.deleteExcuse).toHaveBeenCalledWith('e1', 'LATE');
    expect(api.excuses).toHaveBeenCalledOnce();
    expect(api.sessions).toHaveBeenCalledOnce();
    expect(api.analytics).toHaveBeenCalledOnce();
    expect(page['deletingExcuse']()).toBeNull();
    expect(page['success']()).toContain('حذف شد');
    expect(page['saving']()).toBe(false);
  });

  it('keeps confirmation available and shows the error on failure', async () => {
    api.deleteExcuse.mockRejectedValueOnce(new Error('خطای حذف'));
    const row = excuse('REJECTED');
    page['startDeleteExcuse'](row);
    await page['deleteExcuse'](row);
    expect(page['deletingExcuse']()).toBe('e1');
    expect(page['error']()).toBe('خطای حذف');
    expect(page['saving']()).toBe(false);
    expect(api.excuses).not.toHaveBeenCalled();
  });
});

describe('attendance summary report', () => {
  let page: AttendancePage;
  const role = signal('staff');
  const api = {
    report: vi.fn(),
  };

  const sampleReport: AttendanceReportResponse = {
    from: '2026-12-05',
    to: '2026-12-07',
    totals: { sessions: 2, students: 2, present: 1, absent: 3, late: 1, excused: 1 },
    byClassPeriod: [
      { classId: 'c1', className: 'دهم ریاضی', periodId: 'p1', periodName: 'زنگ اول', sessions: 1, present: 1, absent: 2, late: 0, excused: 0, total: 3 },
      { classId: 'c2', className: 'یازدهم تجربی', periodId: 'p2', periodName: 'زنگ دوم', sessions: 1, present: 0, absent: 1, late: 1, excused: 1, total: 3 },
    ],
    byStudent: [
      {
        studentId: 's1',
        studentName: 'علی کریمی',
        classId: 'c1',
        className: 'دهم ریاضی',
        absent: 2,
        late: 0,
        excused: 0,
        present: 0,
        total: 2,
        periods: [{ periodId: 'p1', periodName: 'زنگ اول', absent: 2, late: 0, excused: 0 }],
      },
      {
        studentId: 's2',
        studentName: 'رضا محمدی',
        classId: 'c2',
        className: 'یازدهم تجربی',
        absent: 1,
        late: 1,
        excused: 1,
        present: 1,
        total: 4,
        periods: [{ periodId: 'p2', periodName: 'زنگ دوم', absent: 1, late: 1, excused: 1 }],
      },
    ],
  };

  beforeEach(() => {
    vi.resetAllMocks();
    role.set('staff');
    api.report.mockResolvedValue(sampleReport);
    TestBed.configureTestingModule({
      providers: [
        { provide: AttendanceApi, useValue: api },
        { provide: DatabaseService, useValue: {} },
        { provide: TeacherClassesService, useValue: {} },
        {
          provide: AuthService,
          useValue: {
            isSuperAdmin: () => role() === 'super_admin',
            isAdmin: () => role() === 'admin',
            isStaff: () => role() === 'staff',
            isTeacher: () => role() === 'teacher',
            hasPermission: () => false,
          },
        },
      ],
    });
    page = TestBed.runInInjectionContext(() => new AttendancePage());
  });

  it('allows super_admin, admin, staff and teacher to view reports, and hides it from student and parent', () => {
    for (const allowed of ['super_admin', 'admin', 'staff', 'teacher']) {
      role.set(allowed);
      expect(page['canViewReport']()).toBe(true);
    }
    for (const denied of ['student', 'parent']) {
      role.set(denied);
      expect(page['canViewReport']()).toBe(false);
    }
  });

  it('loads filtered report, supports sorting and totals, and builds UTF-8 BOM CSV', async () => {
    page['reportClassId'] = 'c1';
    page['reportPeriodId'] = 'p1';
    page['reportStatus'] = 'ABSENT';
    page['reportSearch'] = 'علی';
    await page['loadReport']();

    expect(api.report).toHaveBeenCalledWith(
      expect.objectContaining({
        classId: 'c1',
        periodId: 'p1',
        status: 'ABSENT',
        search: 'علی',
      }),
    );

    // Default sort by absent desc -> s1 (2) before s2 (1)
    expect(page['sortedReportStudents']().map((r) => r.studentId)).toEqual(['s1', 's2']);
    // Toggle absent sort -> asc -> s2 (1) before s1 (2)
    page['toggleStudentSort']('absent');
    expect(page['sortedReportStudents']().map((r) => r.studentId)).toEqual(['s2', 's1']);
    expect(page['reportStudentTotals']()).toEqual({ absent: 3, late: 1, excused: 1, total: 6 });

    // Iranian week start: Monday 2026-12-07 -> Saturday 2026-12-05
    expect(iranWeekStart('2026-12-07')).toBe('2026-12-05');

    const csv = buildAttendanceReportCsv('students', sampleReport.byStudent, sampleReport.byClassPeriod);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('علی کریمی');
    expect(csv).toContain('زنگ اول (2 غیبت)');
    expect(csv).toContain('جمع کل');
  });
});
