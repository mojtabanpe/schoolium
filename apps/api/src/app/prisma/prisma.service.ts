import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client';
import { getCurrentSchoolId } from '../tenant/tenant-context';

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

function mergeWhere(
  existing: Record<string, unknown> | undefined,
  clause: Record<string, unknown>,
): Record<string, unknown> {
  if (!existing || Object.keys(existing).length === 0) return clause;
  return { AND: [existing, clause] };
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(config: ConfigService) {
    const connectionString = config.getOrThrow<string>('DATABASE_URL');
    super({ adapter: new PrismaPg({ connectionString }) });

    const disconnect = () => super.$disconnect();
    const extended = this.$extends({
      client: {
        async onModuleDestroy() {
          await disconnect();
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

            // 1. User queries inside tenant context: scope list/search/count by SchoolMembership
            if (model === 'User') {
              if (READ_MANY_OPS.has(operation)) {
                return query({
                  ...a,
                  where: mergeWhere(
                    a['where'] as Record<string, unknown> | undefined,
                    {
                      memberships: { some: { schoolId } },
                    },
                  ),
                });
              }
              return query(args);
            }

            // 2. Direct tenant-scoped models
            if (DIRECT_TENANT_MODELS.has(model)) {
              if (
                READ_MANY_OPS.has(operation) ||
                WRITE_MANY_OPS.has(operation)
              ) {
                return query({
                  ...a,
                  where: mergeWhere(
                    a['where'] as Record<string, unknown> | undefined,
                    {
                      schoolId,
                    },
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
                return query({ ...a, where: { ...where, schoolId } });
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
                const create = (a['create'] ?? {}) as Record<string, unknown>;
                const nextCreate =
                  create['schoolId'] || create['school']
                    ? create
                    : { ...create, schoolId };
                return query({ ...a, create: nextCreate } as never);
              }

              return query(args);
            }

            // 3. Child models scoped via parent relation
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
                return query({
                  ...a,
                  where:
                    operation === 'findUnique' ||
                    operation === 'findUniqueOrThrow' ||
                    operation === 'update' ||
                    operation === 'delete'
                      ? { ...where, ...clause }
                      : mergeWhere(where, clause),
                });
              }
            }

            return query(args);
          },
        },
      },
    });

    return extended as unknown as this;
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
