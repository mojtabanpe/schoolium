import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import type { Assignment } from '@schoolium/models';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';
import { ClassSubjectsService } from '../../shared/class-subjects';
import { TeacherClassesService } from '../../shared/teacher-classes';
import { Assignments } from './assignments';
import { AssignmentsApi } from './assignments-api';

const assignment = (id: string, classId: string, teacherId: string): Assignment => ({
  id, class_id: classId, teacher_id: teacherId, subject_id: 'math',
  title: id, description: null, due_date: null,
});

describe('assignment filters', () => {
  let component: Assignments;
  const rows = [assignment('a', 'c1', 't1'), assignment('b', 'c2', 't1'), assignment('c', 'c1', 't2')];
  let update: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    update = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) });
    const query = {
      update,
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({ data: [] }),
    };
    TestBed.configureTestingModule({ providers: [
      { provide: DatabaseService, useValue: { client: { from: () => query } } },
      { provide: AssignmentsApi, useValue: {} },
      { provide: ClassSubjectsService, useValue: {} },
      { provide: TeacherClassesService, useValue: {} },
      { provide: AuthService, useValue: { isTeacher: () => false, _profile: () => ({ id: 'admin' }) } },
    ] });
    component = TestBed.runInInjectionContext(() => new Assignments());
    component['assignments'].set(rows);
  });

  it('narrows by class, by teacher, and by their intersection', () => {
    expect(component['filteredAssignments']().map(row => row.id)).toEqual(['a', 'b', 'c']);
    component['filterClassId'].set('c1');
    expect(component['filteredAssignments']().map(row => row.id)).toEqual(['a', 'c']);
    component['filterTeacherId'].set('t1');
    expect(component['filteredAssignments']().map(row => row.id)).toEqual(['a']);
    component['filterClassId'].set('');
    expect(component['filteredAssignments']().map(row => row.id)).toEqual(['a', 'b']);
    component['filterTeacherId'].set('');
    expect(component['filteredAssignments']()).toEqual(rows);
  });

  it('shows an empty result for a teacher with no tasks in the selected class', () => {
    component['filterClassId'].set('c2');
    component['filterTeacherId'].set('t2');
    expect(component['filteredAssignments']()).toEqual([]);
  });

  it('keeps teacher options available across classes and lists each author once', () => {
    component['assignments'].set(rows.map(row => ({ ...row, teacher_name: row.teacher_id === 't1' ? 'احمد' : 'بهار' })));
    component['filterClassId'].set('c2');
    expect(component['assignmentTeachers']()).toEqual([{ id: 't1', name: 'احمد' }, { id: 't2', name: 'بهار' }]);
  });

  it('preserves the author when an admin edits a teacher’s assignment', async () => {
    component['editingId'].set('a');
    component['mForm'] = { title: 'ویرایش', description: '', class_ids: ['c1'], subject_id: 'math', due_date: '' };
    await component['save']();
    expect(update).toHaveBeenCalledOnce();
    expect(update.mock.calls[0][0]).not.toHaveProperty('teacher_id');
  });
});

describe('multi-file assignment submission', () => {
  let component: Assignments;
  let upload: ReturnType<typeof vi.fn>;
  let getPublicUrl: ReturnType<typeof vi.fn>;
  let submit: ReturnType<typeof vi.fn>;
  let mine: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    upload = vi.fn().mockResolvedValue({ error: null });
    getPublicUrl = vi.fn().mockImplementation((path: string) => ({ data: { publicUrl: `https://files.test/${path}` } }));
    submit = vi.fn().mockResolvedValue({});
    mine = vi.fn().mockResolvedValue([]);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: DatabaseService,
          useValue: {
            client: {
              storage: { from: () => ({ upload, getPublicUrl }) },
            },
          },
        },
        { provide: AssignmentsApi, useValue: { submit, mine } },
        { provide: ClassSubjectsService, useValue: {} },
        { provide: TeacherClassesService, useValue: {} },
        { provide: AuthService, useValue: { isTeacher: () => false, isStudent: () => true, _profile: () => ({ id: 'stu-1' }) } },
      ],
    });
    component = TestBed.runInInjectionContext(() => new Assignments());
  });

  it('collects multiple files across picks, allows removing one, and uploads every remaining file as an attachment', async () => {
    component['openSubmit']('a1');
    const page1 = new File(['p1'], 'page1.jpg', { type: 'image/jpeg' });
    const page2 = new File(['p2'], 'page2.jpg', { type: 'image/jpeg' });
    const page3 = new File(['p3'], 'page3.pdf', { type: 'application/pdf' });

    const input1 = { files: [page1, page2], value: 'C:\\fakepath\\page1.jpg' } as unknown as HTMLInputElement;
    component['chooseSubmitFile']({ target: input1 } as unknown as Event);
    expect(component['submitDraft'].files).toHaveLength(2);
    expect(input1.value).toBe('');

    const input2 = { files: [page3], value: 'C:\\fakepath\\page3.pdf' } as unknown as HTMLInputElement;
    component['chooseSubmitFile']({ target: input2 } as unknown as Event);
    expect(component['submitDraft'].files).toHaveLength(3);

    component['removeSubmitFile'](1);
    expect(component['submitDraft'].files.map((f) => f.name)).toEqual(['page1.jpg', 'page3.pdf']);

    component['submitDraft'].text = 'پاسخ دوصفحه‌ای';
    await component['submitAnswer']();

    expect(upload).toHaveBeenCalledTimes(2);
    expect(submit).toHaveBeenCalledWith('a1', {
      text: 'پاسخ دوصفحه‌ای',
      attachments: [
        expect.objectContaining({ fileName: 'page1.jpg', mimeType: 'image/jpeg', sizeBytes: 2 }),
        expect.objectContaining({ fileName: 'page3.pdf', mimeType: 'application/pdf', sizeBytes: 2 }),
      ],
    });
    expect(component['submitDraft']).toEqual({ assignmentId: '', text: '', files: [] });
  });
});
