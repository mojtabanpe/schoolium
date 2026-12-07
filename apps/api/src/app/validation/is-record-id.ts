import { Matches, type ValidationOptions } from 'class-validator';

/**
 * What PostgreSQL's own `uuid` type accepts: 32 hex digits in 8-4-4-4-12 groups.
 * Deliberately *not* RFC 4122 — no version or variant nibble is required.
 */
export const RECORD_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The id of a row that came in with the original data import — a class, a subject, a
 * study field, and **any user**: every teacher and parent, and some students, kept
 * their imported placeholder id. Use it instead of `@IsUUID()` for those, and keep
 * `@IsUUID()` for ids this system generated itself (periods, invoices, questions…).
 *
 * The school's imported ids are hand-authored placeholders like
 * `f1000001-0000-0000-0000-000000000010`: 32 hex digits, but with `0` where RFC 4122
 * wants a version (1–8) and a variant (8/9/a/b). PostgreSQL stores them without
 * complaint, every foreign key and join works, and they are what every other row in
 * the database points at — but `class-validator` 0.15 tightened `@IsUUID()` to require
 * a real version and variant, so any endpoint validating one answered
 * `classId must be a UUID` and refused the request. Roll-call was the visible casualty;
 * exams, behaviour reports, the student file and the class curriculum were all shut in
 * the same way.
 *
 * Loosening this costs nothing: the value is looked up in the database either way, and
 * an id that matches nothing simply finds no row.
 */
export function IsRecordId(validationOptions?: ValidationOptions): PropertyDecorator {
  return Matches(RECORD_ID_PATTERN, {
    message: '$property شناسهٔ معتبری نیست',
    ...validationOptions,
  });
}
