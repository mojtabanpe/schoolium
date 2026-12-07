import 'reflect-metadata';
import { IsUUID, validateSync } from 'class-validator';
import { IsRecordId } from './is-record-id';
import { ClassSubjectDto } from '../academics/academics.dto';

class WithRecordId {
  @IsRecordId() classId!: string;
}
class WithUuid {
  @IsUUID() classId!: string;
}

const check = <T extends object>(instance: T) => validateSync(instance).length === 0;

/** The exact id that made `POST /attendance/roll-call` answer 400 in production. */
const IMPORTED_ID = 'f1000001-0000-0000-0000-000000000010';
const GENERATED_ID = '882abe77-8a68-4835-8e2d-253fc7bdebfa';

describe('IsRecordId', () => {
  it('accepts an imported id that @IsUUID() refuses', () => {
    expect(check(Object.assign(new WithRecordId(), { classId: IMPORTED_ID }))).toBe(true);
    // The behaviour this exists to work around — if this ever starts passing,
    // class-validator has loosened again and the decorator can go.
    expect(check(Object.assign(new WithUuid(), { classId: IMPORTED_ID }))).toBe(false);
  });

  it('still accepts the ids this system generates itself', () => {
    expect(check(Object.assign(new WithRecordId(), { classId: GENERATED_ID }))).toBe(true);
  });

  it('refuses anything that is not 32 hex digits in the right shape', () => {
    for (const bad of [
      '',
      'not-an-id',
      'f1000001-0000-0000-0000-00000000001',
      'f1000001-0000-0000-0000-0000000000100',
      'g1000001-0000-0000-0000-000000000010',
      "f1000001-0000-0000-0000-000000000010' OR 1=1--",
    ]) {
      expect(check(Object.assign(new WithRecordId(), { classId: bad }))).toBe(false);
    }
  });

  it('refuses a value that is not a string at all', () => {
    expect(check(Object.assign(new WithRecordId(), { classId: 42 as unknown as string }))).toBe(false);
  });
});

describe('user ids on DTOs', () => {
  /** An imported teacher — every teacher's id looks like this. */
  const TEACHER_ID = 'a1000001-0000-0000-0000-000000000005';

  it('lets the class curriculum name an imported teacher', () => {
    const row = Object.assign(new ClassSubjectDto(), { subjectId: IMPORTED_ID, teacherId: TEACHER_ID });
    expect(validateSync(row)).toEqual([]);
  });
});
