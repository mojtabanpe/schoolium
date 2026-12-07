import { Injectable, NotFoundException, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../../generated/prisma/client';
import {
  getCurrentSchoolId,
  getCurrentTxClient,
  runWithSchoolId,
  runWithTxClient,
} from '../tenant/tenant-context';

/** Models with a direct `schoolId` column. */
const DIRECT_TENANT_MODELS = new Set<string>([
  'AppRecord',
  'AuditLog',
  'Notification',
  'Attachment',
  'SchoolPeriod',
  'AttendanceSession',
  'AttendanceSetting',
  'ParentMeetingRequest',
  'AssignmentSubmission',
  'Rubric',
  'AssignmentRubric',
  'QuestionBank',
  'Exam',
  'ClassSubject',
  'WeeklyScheduleEntry',
  'CounselorAvailability',
  'CounselingAppointment',
  'CounselingThread',
  'BehaviorReport',
  'StudentRiskScore',
  'TuitionPlan',
  'Invoice',
  'Activity',
  'ConsentForm',
  'BuffetMenu',
  'BuffetOrder',
  'Suggestion',
  'StudentProfile',
  'EnrollmentEvent',
  'MaterialHiddenSubject',
  'CourseMaterial',
]);

/** Child models scoped via their parent relation's `schoolId`. */
const CHILD_TENANT_FILTERS: Record<
  string,
  (schoolId: string) => Record<string, unknown>
> = {
  AttendanceRecord: (schoolId) => ({ session: { schoolId } }),
  AbsenceExcuse: (schoolId) => ({ record: { session: { schoolId } } }),
  SubmissionGrade: (schoolId) => ({ submission: { schoolId } }),
  RubricCriterion: (schoolId) => ({ rubric: { schoolId } }),
  SubmissionCriterionScore: (schoolId) => ({
    grade: { submission: { schoolId } },
  }),
  Question: (schoolId) => ({ bank: { schoolId } }),
  ExamQuestion: (schoolId) => ({ exam: { schoolId } }),
  ExamAttempt: (schoolId) => ({ exam: { schoolId } }),
  ExamAnswer: (schoolId) => ({ attempt: { exam: { schoolId } } }),
  CounselingMessage: (schoolId) => ({ thread: { schoolId } }),
  TuitionPlanOption: (schoolId) => ({ plan: { schoolId } }),
  Payment: (schoolId) => ({ invoice: { schoolId } }),
  InvoiceCheque: (schoolId) => ({ invoice: { schoolId } }),
  ActivityEnrollment: (schoolId) => ({ activity: { schoolId } }),
  NotificationDelivery: (schoolId) => ({ notification: { schoolId } }),
};

const READ_MANY_OPS = new Set([
  'findMany',
  'findFirst',
  'findFirstOrThrow',
  'count',
  'aggregate',
  'groupBy',
]);

const WRITE_MANY_OPS = new Set(['updateMany', 'deleteMany']);

const USER_REF_FIELDS = [
  'studentId',
  'parentId',
  'teacherId',
  'counselorId',
  'recipientId',
] as const;

const APP_RECORD_REF_FIELDS: Record<string, { table: string; label: string }> =
  {
    classId: { table: 'public.classes', label: 'کلاس' },
    subjectId: { table: 'public.subjects', label: 'درس' },
    assignmentId: { table: 'public.assignments', label: 'تکلیف' },
  };

function mergeWhere(
  existing: Record<string, unknown> | undefined,
  clause: Record<string, unknown>,
): Record<string, unknown> {
  if (!existing || Object.keys(existing).length === 0) return clause;
  return { AND: [existing, clause] };
}

function mapNotFound(err: unknown): never {
  if (
    err instanceof Prisma.PrismaClientKnownRequestError &&
    err.code === 'P2025'
  ) {
    throw new NotFoundException('رکورد مورد نظر یافت نشد');
  }
  throw err;
}

/**
 * Centrally verifies that every foreign-key / cross-entity ID written into a
 * tenant-scoped model belongs to the active `schoolId`. Runs outside the
 * active `TenantContext` to avoid recursive `$extends` calls.
 */
async function assertTenantRefs(
  rawClient: PrismaClient,
  schoolId: string,
  model: string,
  payloads: Record<string, unknown>[],
): Promise<void> {
  if (
    model === 'AppRecord' ||
    model === 'AuditLog' ||
    model === 'SchoolMembership'
  ) {
    return;
  }

  const client = getCurrentTxClient<PrismaClient>() ?? rawClient;

  await runWithSchoolId(undefined, async () => {
    for (const payload of payloads) {
      if (!payload || typeof payload !== 'object') continue;

      for (const field of USER_REF_FIELDS) {
        const userId = payload[field];
        if (typeof userId === 'string' && userId.length > 0) {
          const member = await client.schoolMembership.findFirst({
            where: { userId, schoolId },
            select: { id: true },
          });
          if (!member) {
            throw new NotFoundException(
              'کاربر انتخاب‌شده در این مدرسه یافت نشد',
            );
          }
        }
      }

      if (model !== 'User') {
        for (const [field, meta] of Object.entries(APP_RECORD_REF_FIELDS)) {
          const sourceId = payload[field];
          if (typeof sourceId === 'string' && sourceId.length > 0) {
            const rec = await client.appRecord.findFirst({
              where: { schoolId, sourceTable: meta.table, sourceId },
              select: { sourceId: true },
            });
            if (!rec) {
              throw new NotFoundException(
                `${meta.label} انتخاب‌شده در این مدرسه یافت نشد`,
              );
            }
          }
        }
      }

      const entityChecks: [string, () => Promise<{ id: string } | null>][] = [
        [
          'planId',
          () =>
            client.tuitionPlan.findFirst({
              where: { id: String(payload['planId']), schoolId },
              select: { id: true },
            }),
        ],
        [
          'optionId',
          () =>
            client.tuitionPlanOption.findFirst({
              where: {
                id: String(payload['optionId']),
                plan: { schoolId },
              },
              select: { id: true },
            }),
        ],
        [
          'invoiceId',
          () =>
            client.invoice.findFirst({
              where: { id: String(payload['invoiceId']), schoolId },
              select: { id: true },
            }),
        ],
        [
          'periodId',
          () =>
            client.schoolPeriod.findFirst({
              where: { id: String(payload['periodId']), schoolId },
              select: { id: true },
            }),
        ],
        [
          'sessionId',
          () =>
            client.attendanceSession.findFirst({
              where: { id: String(payload['sessionId']), schoolId },
              select: { id: true },
            }),
        ],
        [
          'rubricId',
          () =>
            client.rubric.findFirst({
              where: { id: String(payload['rubricId']), schoolId },
              select: { id: true },
            }),
        ],
        [
          'bankId',
          () =>
            client.questionBank.findFirst({
              where: { id: String(payload['bankId']), schoolId },
              select: { id: true },
            }),
        ],
        [
          'examId',
          () =>
            client.exam.findFirst({
              where: { id: String(payload['examId']), schoolId },
              select: { id: true },
            }),
        ],
        [
          'activityId',
          () =>
            client.activity.findFirst({
              where: { id: String(payload['activityId']), schoolId },
              select: { id: true },
            }),
        ],
        [
          'menuId',
          () =>
            client.buffetMenu.findFirst({
              where: { id: String(payload['menuId']), schoolId },
              select: { id: true },
            }),
        ],
        [
          'threadId',
          () =>
            client.counselingThread.findFirst({
              where: { id: String(payload['threadId']), schoolId },
              select: { id: true },
            }),
        ],
        [
          'availabilityId',
          () =>
            client.counselorAvailability.findFirst({
              where: { id: String(payload['availabilityId']), schoolId },
              select: { id: true },
            }),
        ],
      ];

      for (const [field, check] of entityChecks) {
        const val = payload[field];
        if (typeof val === 'string' && val.length > 0) {
          const found = await check();
          if (!found) {
            throw new NotFoundException(
              'مرجع انتخاب‌شده در این مدرسه یافت نشد',
            );
          }
        }
      }
    }
  });
}

function buildTenantExtension(rawClient: PrismaClient) {
  const extended = rawClient.$extends({
    client: {
      async onModuleDestroy() {
        await rawClient.$disconnect();
      },
    },
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const schoolId = getCurrentSchoolId();
          if (!schoolId || !model) {
            return query(args);
          }

          const a = (args ?? {}) as Record<string, unknown>;

          // 1. User queries inside tenant context: scope by SchoolMembership
          if (model === 'User') {
            if (READ_MANY_OPS.has(operation)) {
              return query({
                ...a,
                where: mergeWhere(
                  a['where'] as Record<string, unknown> | undefined,
                  { memberships: { some: { schoolId } } },
                ),
              });
            }
            if (
              operation === 'findUnique' ||
              operation === 'findUniqueOrThrow'
            ) {
              const where = (a['where'] ?? {}) as Record<string, unknown>;
              // Scope id lookups strictly to the active school (leave username/email uniqueness checks global)
              if (where['id'] && !where['username'] && !where['email']) {
                try {
                  return await query({
                    ...a,
                    where: { ...where, memberships: { some: { schoolId } } },
                  });
                } catch (err) {
                  mapNotFound(err);
                }
              }
            }
            return query(args);
          }

          // 2. Validate foreign-key references on writes
          if (
            DIRECT_TENANT_MODELS.has(model) ||
            model in CHILD_TENANT_FILTERS
          ) {
            if (operation === 'create' || operation === 'update') {
              const data = a['data'] as Record<string, unknown> | undefined;
              if (data)
                await assertTenantRefs(rawClient, schoolId, model, [data]);
            } else if (
              operation === 'createMany' ||
              operation === 'createManyAndReturn'
            ) {
              const data = a['data'];
              const rows = Array.isArray(data)
                ? (data as Record<string, unknown>[])
                : data && typeof data === 'object'
                  ? [data as Record<string, unknown>]
                  : [];
              if (rows.length) {
                await assertTenantRefs(rawClient, schoolId, model, rows);
              }
            } else if (operation === 'upsert') {
              const payloads: Record<string, unknown>[] = [];
              if (a['where'] && typeof a['where'] === 'object') {
                payloads.push(a['where'] as Record<string, unknown>);
              }
              if (a['create'] && typeof a['create'] === 'object') {
                payloads.push(a['create'] as Record<string, unknown>);
              }
              if (a['update'] && typeof a['update'] === 'object') {
                payloads.push(a['update'] as Record<string, unknown>);
              }
              await assertTenantRefs(rawClient, schoolId, model, payloads);
            }
          }

          // 3. Direct tenant-scoped models
          if (DIRECT_TENANT_MODELS.has(model)) {
            if (READ_MANY_OPS.has(operation) || WRITE_MANY_OPS.has(operation)) {
              return query({
                ...a,
                where: mergeWhere(
                  a['where'] as Record<string, unknown> | undefined,
                  { schoolId },
                ),
              });
            }

            if (
              operation === 'findUnique' ||
              operation === 'findUniqueOrThrow' ||
              operation === 'update' ||
              operation === 'delete'
            ) {
              if (model === 'AppRecord') return query(args);
              const where = (a['where'] ?? {}) as Record<string, unknown>;
              try {
                return await query({ ...a, where: { ...where, schoolId } });
              } catch (err) {
                mapNotFound(err);
              }
            }

            if (operation === 'create') {
              const data = (a['data'] ?? {}) as Record<string, unknown>;
              if (!data['schoolId'] && !data['school']) {
                return query({ ...a, data: { ...data, schoolId } });
              }
              return query(args);
            }

            if (
              operation === 'createMany' ||
              operation === 'createManyAndReturn'
            ) {
              const data = a['data'];
              if (Array.isArray(data)) {
                return query({
                  ...a,
                  data: data.map((item: Record<string, unknown>) =>
                    item['schoolId'] ? item : { ...item, schoolId },
                  ),
                });
              }
              if (data && typeof data === 'object') {
                const row = data as Record<string, unknown>;
                if (!row['schoolId']) {
                  return query({ ...a, data: { ...row, schoolId } });
                }
              }
              return query(args);
            }

            if (operation === 'upsert') {
              const where = (a['where'] ?? {}) as Record<string, unknown>;
              const create = (a['create'] ?? {}) as Record<string, unknown>;
              const nextCreate =
                create['schoolId'] || create['school']
                  ? create
                  : { ...create, schoolId };
              const nextWhere =
                model === 'AppRecord' || where['schoolId']
                  ? where
                  : { ...where, schoolId };
              return query({
                ...a,
                where: nextWhere,
                create: nextCreate,
              } as never);
            }

            return query(args);
          }

          // 4. Child models scoped via parent relation
          const childFilterFn = CHILD_TENANT_FILTERS[model];
          if (childFilterFn) {
            const clause = childFilterFn(schoolId);
            if (
              READ_MANY_OPS.has(operation) ||
              WRITE_MANY_OPS.has(operation) ||
              operation === 'findUnique' ||
              operation === 'findUniqueOrThrow' ||
              operation === 'update' ||
              operation === 'delete'
            ) {
              const where = (a['where'] ?? {}) as Record<string, unknown>;
              try {
                return await query({
                  ...a,
                  where:
                    operation === 'findUnique' ||
                    operation === 'findUniqueOrThrow' ||
                    operation === 'update' ||
                    operation === 'delete'
                      ? { ...where, ...clause }
                      : mergeWhere(where, clause),
                });
              } catch (err) {
                mapNotFound(err);
              }
            }
          }

          return query(args);
        },
      },
    },
  });
  return new Proxy(extended, {
    get(target, prop, receiver) {
      if (prop === '$transaction') {
        const origTx = Reflect.get(target, prop, receiver) as (
          arg: unknown,
          options?: unknown,
        ) => unknown;
        return (arg: unknown, options?: unknown) => {
          if (typeof arg === 'function') {
            return origTx.call(
              target,
              (tx: unknown) =>
                runWithTxClient(tx, () =>
                  (arg as (client: unknown) => unknown)(tx),
                ),
              options,
            );
          }
          return origTx.call(target, arg, options);
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(config: ConfigService) {
    const connectionString = config.getOrThrow<string>('DATABASE_URL');
    super({ adapter: new PrismaPg({ connectionString }) });
    return buildTenantExtension(this) as unknown as this;
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
