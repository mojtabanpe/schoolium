import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import {
  AttendanceStatus,
  ExamAttemptStatus,
  ExcuseStatus,
  PeriodKind,
  QuestionKind,
  Role,
} from '../../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import { runWithSchoolId } from './tenant-context';

const describeLive = process.env['DATABASE_URL'] ? describe : describe.skip;

describeLive(
  'Phase 2B interactive $transaction workflows for School B (live PostgreSQL)',
  () => {
    let prisma: PrismaService;

    const tag = randomUUID().slice(0, 8);
    const schoolAId = randomUUID();
    const schoolBId = randomUUID();
    const adminBId = randomUUID();
    const studentAId = randomUUID();
    const studentBId = randomUUID();
    const classBId = randomUUID();
    const subjectBId = randomUUID();
    const assignmentBId = randomUUID();
    let periodBId = '';

    beforeAll(async () => {
      prisma = new PrismaService(new ConfigService());
      await prisma.$connect();

      await prisma.school.createMany({
        data: [
          {
            id: schoolAId,
            code: `tx-a-${tag}`,
            name: `Tx School A ${tag}`,
            subdomain: `tx-a-${tag}`,
            published: true,
          },
          {
            id: schoolBId,
            code: `tx-b-${tag}`,
            name: `Tx School B ${tag}`,
            subdomain: `tx-b-${tag}`,
            published: true,
          },
        ],
      });

      await prisma.user.createMany({
        data: [
          {
            id: adminBId,
            email: `tx-admin-b-${tag}@test.local`,
            username: `tx-admin-b-${tag}`,
            passwordHash: 'test-hash',
            fullName: 'مدیر مدرسه ب',
            role: Role.ADMIN,
          },
          {
            id: studentAId,
            email: `tx-stu-a-${tag}@test.local`,
            username: `tx-stu-a-${tag}`,
            passwordHash: 'test-hash',
            fullName: 'دانش‌آموز مدرسه الف',
            role: Role.STUDENT,
          },
          {
            id: studentBId,
            email: `tx-stu-b-${tag}@test.local`,
            username: `tx-stu-b-${tag}`,
            passwordHash: 'test-hash',
            fullName: 'دانش‌آموز مدرسه ب',
            role: Role.STUDENT,
            classId: classBId,
          },
        ],
      });

      await prisma.schoolMembership.createMany({
        data: [
          { userId: studentAId, schoolId: schoolAId, schoolRole: Role.STUDENT },
          { userId: adminBId, schoolId: schoolBId, schoolRole: Role.ADMIN },
          { userId: studentBId, schoolId: schoolBId, schoolRole: Role.STUDENT },
        ],
      });

      await prisma.appRecord.createMany({
        data: [
          {
            schoolId: schoolBId,
            sourceTable: 'public.classes',
            sourceId: classBId,
            payload: { id: classBId, name: 'دهم ب' },
          },
          {
            schoolId: schoolBId,
            sourceTable: 'public.subjects',
            sourceId: subjectBId,
            payload: { id: subjectBId, name: 'ریاضی ب' },
          },
          {
            schoolId: schoolBId,
            sourceTable: 'public.assignments',
            sourceId: assignmentBId,
            payload: {
              id: assignmentBId,
              class_id: classBId,
              subject_id: subjectBId,
              title: 'تکلیف ب',
            },
          },
        ],
      });

      const periodB = await runWithSchoolId(
        schoolBId,
        async () =>
          await prisma.schoolPeriod.create({
            data: {
              name: 'زنگ اول ب',
              kind: PeriodKind.CLASS,
              startMinute: 480,
              endMinute: 540,
              sortOrder: 1,
            },
          }),
      );
      periodBId = periodB.id;
    });

    afterAll(async () => {
      if (!prisma) return;
      await prisma.school.deleteMany({
        where: { id: { in: [schoolAId, schoolBId] } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: [adminBId, studentAId, studentBId] } },
      });
      await prisma.$disconnect();
    });

    it('1) runs fresh roll-call and repeat roll-call inside $transaction, and still blocks School A student', async () => {
      const rollDate = new Date('2027-04-01T00:00:00.000Z');

      // Fresh session + attendanceRecord in same interactive transaction
      const first = await runWithSchoolId(schoolBId, async () =>
        prisma.$transaction(async (tx) => {
          const session = await tx.attendanceSession.upsert({
            where: {
              classId_periodId_date: {
                classId: classBId,
                periodId: periodBId,
                date: rollDate,
              },
            },
            create: {
              classId: classBId,
              periodId: periodBId,
              date: rollDate,
              createdById: adminBId,
            },
            update: {},
          });
          const record = await tx.attendanceRecord.upsert({
            where: {
              sessionId_studentId: {
                sessionId: session.id,
                studentId: studentBId,
              },
            },
            create: {
              sessionId: session.id,
              studentId: studentBId,
              status: AttendanceStatus.ABSENT,
              recordedById: adminBId,
            },
            update: { status: AttendanceStatus.ABSENT },
          });
          return { session, record };
        }),
      );
      expect(first.session.schoolId).toBe(schoolBId);
      expect(first.record.status).toBe(AttendanceStatus.ABSENT);

      // Repeat roll-call on same session
      const second = await runWithSchoolId(schoolBId, async () =>
        prisma.$transaction(async (tx) => {
          const session = await tx.attendanceSession.upsert({
            where: {
              classId_periodId_date: {
                classId: classBId,
                periodId: periodBId,
                date: rollDate,
              },
            },
            create: {
              classId: classBId,
              periodId: periodBId,
              date: rollDate,
              createdById: adminBId,
            },
            update: {},
          });
          return tx.attendanceRecord.upsert({
            where: {
              sessionId_studentId: {
                sessionId: session.id,
                studentId: studentBId,
              },
            },
            create: {
              sessionId: session.id,
              studentId: studentBId,
              status: AttendanceStatus.LATE,
              recordedById: adminBId,
            },
            update: { status: AttendanceStatus.LATE },
          });
        }),
      );
      expect(second.status).toBe(AttendanceStatus.LATE);

      // Cross-school student inside interactive transaction is STILL rejected with 404
      await expect(
        runWithSchoolId(schoolBId, async () =>
          prisma.$transaction(async (tx) => {
            const session = await tx.attendanceSession.findFirstOrThrow({
              where: { classId: classBId, periodId: periodBId, date: rollDate },
            });
            return tx.attendanceRecord.create({
              data: {
                sessionId: session.id,
                studentId: studentAId,
                status: AttendanceStatus.PRESENT,
                recordedById: adminBId,
              },
            });
          }),
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('2) creates an exam with questions, student attempt, and graded answer inside $transaction', async () => {
      const result = await runWithSchoolId(schoolBId, async () =>
        prisma.$transaction(async (tx) => {
          const bank = await tx.questionBank.create({
            data: {
              title: `بانک سؤال ب ${tag}`,
              subjectId: subjectBId,
              ownerId: adminBId,
            },
          });
          const question = await tx.question.create({
            data: {
              bankId: bank.id,
              kind: QuestionKind.FREE_RESPONSE,
              text: '۲ + ۲ چند می‌شود؟',
              answerNote: '4',
              defaultPoints: 5,
              createdById: adminBId,
            },
          });
          const exam = await tx.exam.create({
            data: {
              title: `آزمون ب ${tag}`,
              classId: classBId,
              subjectId: subjectBId,
              durationMinutes: 30,
              isPublished: true,
              createdById: adminBId,
            },
          });
          const eq = await tx.examQuestion.create({
            data: {
              examId: exam.id,
              questionId: question.id,
              sortOrder: 1,
              points: 5,
            },
          });
          const attempt = await tx.examAttempt.create({
            data: {
              examId: exam.id,
              studentId: studentBId,
              status: ExamAttemptStatus.GRADED,
              score: 5,
              maxScore: 5,
              markedById: adminBId,
            },
          });
          const answer = await tx.examAnswer.upsert({
            where: {
              attemptId_examQuestionId: {
                attemptId: attempt.id,
                examQuestionId: eq.id,
              },
            },
            create: {
              attemptId: attempt.id,
              examQuestionId: eq.id,
              text: '4',
              score: 5,
            },
            update: { score: 5 },
          });
          return { exam, attempt, answer };
        }),
      );

      expect(result.exam.schoolId).toBe(schoolBId);
      expect(Number(result.answer.score)).toBe(5);
    });

    it('3) opens a counseling thread and posts the first message inside $transaction', async () => {
      const thread = await runWithSchoolId(schoolBId, async () =>
        prisma.$transaction(async (tx) => {
          const created = await tx.counselingThread.create({
            data: {
              counselorId: adminBId,
              studentId: studentBId,
              subject: `گفت‌وگوی مشاوره ب ${tag}`,
            },
          });
          const msg = await tx.counselingMessage.create({
            data: {
              threadId: created.id,
              senderId: studentBId,
              body: 'سلام، نیاز به برنامه‌ریزی درسی دارم.',
            },
          });
          return { created, msg };
        }),
      );

      expect(thread.created.schoolId).toBe(schoolBId);
      expect(thread.msg.threadId).toBe(thread.created.id);
    });

    it('4) creates a rubric, links it to an assignment, submits and grades with criterion scores inside $transaction', async () => {
      const graded = await runWithSchoolId(schoolBId, async () =>
        prisma.$transaction(async (tx) => {
          const rubric = await tx.rubric.create({
            data: {
              title: `روبریک ب ${tag}`,
              createdById: adminBId,
            },
          });
          const criterion = await tx.rubricCriterion.create({
            data: {
              rubricId: rubric.id,
              title: 'دقت پاسخ',
              maxScore: 10,
              sortOrder: 1,
            },
          });
          await tx.assignmentRubric.upsert({
            where: { assignmentId: assignmentBId },
            create: {
              assignmentId: assignmentBId,
              rubricId: rubric.id,
              attachedById: adminBId,
            },
            update: { rubricId: rubric.id },
          });
          const submission = await tx.assignmentSubmission.upsert({
            where: {
              assignmentId_studentId: {
                assignmentId: assignmentBId,
                studentId: studentBId,
              },
            },
            create: {
              assignmentId: assignmentBId,
              studentId: studentBId,
              text: 'پاسخ دانش‌آموز ب',
            },
            update: { text: 'پاسخ دانش‌آموز ب' },
          });
          const grade = await tx.submissionGrade.upsert({
            where: { submissionId: submission.id },
            create: {
              submissionId: submission.id,
              score: 9,
              maxScore: 10,
              gradedById: adminBId,
            },
            update: { score: 9 },
          });
          const score = await tx.submissionCriterionScore.create({
            data: {
              gradeId: grade.id,
              criterionId: criterion.id,
              score: 9,
            },
          });
          return { rubric, grade, score };
        }),
      );

      expect(graded.rubric.schoolId).toBe(schoolBId);
      expect(Number(graded.score.score)).toBe(9);
    });

    it('5) submits and approves an absence excuse inside $transaction', async () => {
      const excuseDate = new Date('2027-04-02T00:00:00.000Z');

      const reviewed = await runWithSchoolId(schoolBId, async () =>
        prisma.$transaction(async (tx) => {
          const session = await tx.attendanceSession.create({
            data: {
              classId: classBId,
              periodId: periodBId,
              date: excuseDate,
              createdById: adminBId,
            },
          });
          const record = await tx.attendanceRecord.create({
            data: {
              sessionId: session.id,
              studentId: studentBId,
              status: AttendanceStatus.ABSENT,
              recordedById: adminBId,
            },
          });
          const excuse = await tx.absenceExcuse.upsert({
            where: { recordId: record.id },
            create: {
              recordId: record.id,
              submittedById: studentBId,
              reason: 'گواهی پزشکی',
              status: ExcuseStatus.PENDING,
            },
            update: { reason: 'گواهی پزشکی' },
          });
          const approved = await tx.absenceExcuse.update({
            where: { id: excuse.id },
            data: {
              status: ExcuseStatus.APPROVED,
              reviewedById: adminBId,
              reviewedAt: new Date(),
            },
          });
          const updatedRecord = await tx.attendanceRecord.update({
            where: { id: record.id },
            data: { status: AttendanceStatus.EXCUSED },
          });
          return { approved, updatedRecord };
        }),
      );

      expect(reviewed.approved.status).toBe(ExcuseStatus.APPROVED);
      expect(reviewed.updatedRecord.status).toBe(AttendanceStatus.EXCUSED);
    });
  },
);
