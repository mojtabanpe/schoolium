import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { DeleteExcuseDto, RollCallDto } from './attendance.dto';

/**
 * The body a teacher's browser actually sends, with the school's real class id.
 *
 * `f1000001-…` is an imported id: 32 hex digits, but with `0` where RFC 4122 wants a
 * version and a variant. `@IsUUID()` refused it and the whole roll-call answered
 * `400 classId must be a UUID`, so no attendance could be taken at all.
 */
const productionBody = {
  classId: 'f1000001-0000-0000-0000-000000000010',
  periodId: '882abe77-8a68-4835-8e2d-253fc7bdebfa',
  date: '2026-09-22',
  records: [
    { studentId: '022e4b38-74bc-46a3-a0a4-bcabbd246c3c', status: 'EXCUSED', note: '' },
    { studentId: 'd4e726a9-3570-49da-ba50-c019738489a4', status: 'ABSENT', note: '' },
    { studentId: '1ed01837-d673-44c1-a74b-8b6069f34400', status: 'LATE', note: '' },
    { studentId: '0862258d-9ae3-4246-91fc-6e266c0208b9', status: 'PRESENT', note: '' },
  ],
};

/** The same settings `main.ts` gives the global `ValidationPipe`. */
const validate = (body: unknown) =>
  validateSync(plainToInstance(RollCallDto, body), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

describe('RollCallDto', () => {
  it('accepts a roll-call for a class whose id came in with the data import', () => {
    expect(validate(productionBody)).toHaveLength(0);
  });

  it('still refuses a class id that is not an id at all', () => {
    const errors = validate({ ...productionBody, classId: 'f1000001' });
    expect(errors.map((error) => error.property)).toContain('classId');
  });

  it('refuses a record with a status the school does not use', () => {
    const errors = validate({
      ...productionBody,
      records: [{ studentId: '022e4b38-74bc-46a3-a0a4-bcabbd246c3c', status: 'MAYBE' }],
    });
    expect(errors).not.toHaveLength(0);
  });

  it('refuses a field nobody declared, as the global pipe is configured to', () => {
    const errors = validate({ ...productionBody, sneaky: true });
    expect(errors.map((error) => error.property)).toContain('sneaky');
  });
});


describe('delete excuse validation', () => {
  it.each(['ABSENT', 'LATE', undefined])('accepts replacement %s', (restoreStatus) => {
    expect(validateSync(plainToInstance(DeleteExcuseDto, { restoreStatus }))).toHaveLength(0);
  });
  it.each(['PRESENT', 'EXCUSED', 'invalid'])('refuses replacement %s', (restoreStatus) => {
    expect(validateSync(plainToInstance(DeleteExcuseDto, { restoreStatus }))).not.toHaveLength(0);
  });
});
