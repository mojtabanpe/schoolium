import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { AttachmentOwnerType, ExamAttemptStatus, ExamKind, NotificationChannel, QuestionKind, Role } from '../../generated/prisma/enums';
import { AttachmentsService } from '../attachments/attachments.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import { examNotificationTime, NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { teachingKey, teachingPairs } from '../academics/teaching-scope';
import type { AnswerDto, ExamDto, MarkAttemptDto, QuestionBankDto, QuestionDto, SetExamQuestionsDto, SubmitAttemptDto } from './exams.dto';

/** A choice as stored in `Question.options`. */
interface QuestionOption {
  id: string;
  text: string;
}

/** The full mark of a file paper whose author left `totalPoints` empty — the school's scale. */
const DEFAULT_FILE_PAPER_POINTS = 20;

/** The question shape a student is allowed to see — no answer key, ever. */
const STUDENT_QUESTION_SELECT = {
  id: true,
  kind: true,
  text: true,
  options: true,
  topic: true,
} satisfies Prisma.QuestionSelect;

@Injectable()
export class ExamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly attachments: AttachmentsService,
  ) {}

  // ------------------------------------------------------------ question bank

  banks() {
    return this.prisma.questionBank.findMany({
      where: { isActive: true },
      include: { _count: { select: { questions: true } } },
      orderBy: { title: 'asc' },
    });
  }

  createBank(body: QuestionBankDto, actor: AuthenticatedUser) {
    return this.prisma.questionBank.create({
      data: { title: body.title.trim(), subjectId: body.subjectId ?? null, description: body.description?.trim() || null, ownerId: actor.id },
    });
  }

  async questions(bankId: string, topic?: string) {
    return this.prisma.question.findMany({
      where: { bankId, ...(topic ? { topic } : {}) },
      orderBy: { createdAt: 'desc' },
    });
  }

  async addQuestion(bankId: string, body: QuestionDto, actor: AuthenticatedUser) {
    const bank = await this.prisma.questionBank.findFirst({ where: { id: bankId, isActive: true } });
    if (!bank) throw new NotFoundException('بانک سؤال پیدا نشد');
    const options = this.validateQuestion(body);
    return this.prisma.question.create({
      data: {
        bankId,
        kind: body.kind,
        text: body.text.trim(),
        options: options === null ? Prisma.JsonNull : options as unknown as Prisma.InputJsonValue,
        correctOptionId: body.kind === QuestionKind.MULTIPLE_CHOICE ? body.correctOptionId ?? null : null,
        answerNote: body.answerNote?.trim() || null,
        topic: body.topic?.trim() || null,
        defaultPoints: body.defaultPoints ?? 1,
        createdById: actor.id,
      },
    });
  }

  async updateQuestion(id: string, body: QuestionDto, actor: AuthenticatedUser) {
    const options = this.validateQuestion(body);
    return this.prisma.$transaction(async (tx) => {
      const question = await tx.question.findUnique({ where: { id } });
      if (!question) throw new NotFoundException('سؤال پیدا نشد');
      if (actor.role !== Role.ADMIN && actor.role !== Role.SUPER_ADMIN && question.createdById !== actor.id) {
        throw new ForbiddenException('فقط سازنده سؤال می‌تواند آن را ویرایش کند');
      }
      const used = await tx.examQuestion.count({ where: { questionId: id, exam: { OR: [{ isPublished: true }, { attempts: { some: {} } }] } } });
      if (used) throw new BadRequestException('سؤال آزمون منتشرشده یا دارای شرکت‌کننده قابل ویرایش نیست');
      return tx.question.update({ where: { id }, data: {
        kind: body.kind, text: body.text.trim(), options: options === null ? Prisma.JsonNull : options as unknown as Prisma.InputJsonValue,
        correctOptionId: body.kind === QuestionKind.MULTIPLE_CHOICE ? body.correctOptionId : null,
        topic: body.topic?.trim() || null, answerNote: body.answerNote === undefined ? question.answerNote : body.answerNote.trim() || null,
        defaultPoints: body.defaultPoints ?? Number(question.defaultPoints),
      } });
    });
  }

  async fileAccess(examId: string, actor: AuthenticatedUser) {
    const exam = await this.prisma.exam.findUnique({ where: { id: examId } });
    if (!exam) return { read: false, write: false };
    if (this.canAuthor(exam, actor)) return { read: true, write: !exam.isPublished && !(await this.prisma.examAttempt.count({ where: { examId } })) };
    if (await this.canMark(exam, actor)) return { read: true, write: false };
    const scope = await this.visibleClassIds(actor);
    const available = !exam.scheduledAt || exam.scheduledAt.getTime() <= Date.now() || exam.kind !== ExamKind.EXAM;
    return { read: exam.isPublished && available && scope !== 'all' && this.classesOf(exam).some((id) => scope.includes(id)), write: false };
  }

  // ------------------------------------------------------------------- exams

  async createExam(body: ExamDto, actor: AuthenticatedUser) {
    if (!this.isOffice(actor)) throw new ForbiddenException('تعریف آزمون با کادر مدرسه است؛ معلم آزمون‌های درس خود را می‌بیند و تصحیح می‌کند');
    if (!body.title.trim()) throw new BadRequestException('عنوان آزمون لازم است');
    const classIds = [...new Set([...(body.classIds ?? []), ...(body.classId ? [body.classId] : [])])];
    if (!classIds.length) throw new BadRequestException('دست‌کم یک کلاس انتخاب کنید');
    const entries = body.questions ?? [];
    const ids = entries.map((row) => row.questionId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('سؤال تکراری در آزمون');
    return this.prisma.$transaction(async (tx) => {
    const questions = await tx.question.findMany({ where: { id: { in: ids } } });
    if (questions.length !== ids.length) throw new BadRequestException('یکی از سؤال‌ها پیدا نشد');
    return tx.exam.create({
      data: {
        kind: body.kind ?? ExamKind.EXAM,
        title: body.title.trim(),
        classId: classIds[0],
        classIds,
        subjectId: body.subjectId ?? null,
        scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null,
        durationMinutes: body.durationMinutes ?? null,
        totalPoints: body.totalPoints ?? null,
        isPublished: false,
        questions: { create: entries.map((entry, index) => ({
          questionId: entry.questionId, sortOrder: index,
          points: entry.points ?? questions.find((question) => question.id === entry.questionId)?.defaultPoints ?? 1,
        })) },
        createdById: actor.id,
      },
    });
    });
  }

  /**
   * Replaces the paper. Refused once anyone has sat it — changing the questions under
   * a submitted attempt would silently restate what that student was asked.
   */
  async setQuestions(examId: string, body: SetExamQuestionsDto, actor: AuthenticatedUser) {
    const exam = await this.examFor(examId, actor);
    const attempts = await this.prisma.examAttempt.count({ where: { examId } });
    if (attempts) throw new BadRequestException('این آزمون شرکت‌کننده دارد و سؤالاتش قابل تغییر نیست');
    const ids = body.questions.map((row) => row.questionId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('سؤال تکراری در آزمون');
    const questions = await this.prisma.question.findMany({ where: { id: { in: ids } } });
    if (questions.length !== ids.length) throw new BadRequestException('یکی از سؤال‌ها پیدا نشد');

    await this.prisma.$transaction(async (tx) => {
      await tx.examQuestion.deleteMany({ where: { examId } });
      for (const [index, row] of body.questions.entries()) {
        const question = questions.find((item) => item.id === row.questionId);
        await tx.examQuestion.create({
          data: {
            examId,
            questionId: row.questionId,
            sortOrder: index,
            // Frozen at the price the question had when it was put on this paper.
            points: row.points ?? question?.defaultPoints ?? 1,
          },
        });
      }
    });
    return this.paper(exam.id, actor);
  }

  async publish(examId: string, actor: AuthenticatedUser) {
    const exam = await this.examFor(examId, actor);
    // A paper may be bank questions, a PDF, or both — what it cannot be is neither.
    const count = await this.prisma.examQuestion.count({ where: { examId } });
    if (!count && !(await this.attachments.list(AttachmentOwnerType.EXAM, examId)).length) {
      throw new BadRequestException('برای انتشار، دست‌کم یک سؤال تعریف کنید یا فایل سؤالات (PDF) را پیوست کنید');
    }
    const published = await this.prisma.exam.update({ where: { id: examId }, data: { isPublished: true } });
    for (const student of await this.classStudents(this.classesOf(exam))) {
      await this.notifications.publish({
        userId: student.id,
        type: 'exam.published',
        title: `${this.kindLabel(exam.kind)} تازه: ${exam.title}`,
        body: exam.scheduledAt ? examNotificationTime.format(exam.scheduledAt) : null,
        link: '/exams',
        dedupeKey: `exam:published:${examId}:${student.id}`,
      });
    }
    return published;
  }

  /**
   * Deletes a paper — its questions-on-paper, attempts and answers go with it by
   * cascade, and the files hung off the paper and its attempts are removed from
   * storage. A paper nobody has sat is its author's to delete; one with attempts
   * carries students' marks (and the report card reads them), so only an admin may.
   */
  /**
   * Delete a question. A question that sits on a published paper, or one somebody has
   * already answered, is part of a record and stays; on a draft paper it is simply
   * taken off that paper first.
   */
  async deleteQuestion(id: string, actor: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx) => {
      const question = await tx.question.findUnique({ where: { id } });
      if (!question) throw new NotFoundException('سؤال پیدا نشد');
      if (actor.role !== Role.ADMIN && actor.role !== Role.SUPER_ADMIN && question.createdById !== actor.id) {
        throw new ForbiddenException('فقط سازنده سؤال می‌تواند آن را حذف کند');
      }
      const locked = await tx.examQuestion.count({ where: { questionId: id, exam: { OR: [{ isPublished: true }, { attempts: { some: {} } }] } } });
      if (locked) throw new BadRequestException('این سؤال در آزمون منتشرشده یا دارای شرکت‌کننده آمده و قابل حذف نیست');
      await tx.examQuestion.deleteMany({ where: { questionId: id } });
      await tx.question.delete({ where: { id } });
      return { id };
    });
  }

  /**
   * Delete a bank with its questions. Questions that a published or answered paper
   * still points at cannot go, so such a bank is retired (hidden) instead, with
   * every other question removed.
   */
  async deleteBank(id: string, actor: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx) => {
      const bank = await tx.questionBank.findFirst({ where: { id, isActive: true } });
      if (!bank) throw new NotFoundException('بانک سؤال پیدا نشد');
      if (actor.role !== Role.ADMIN && actor.role !== Role.SUPER_ADMIN && bank.ownerId !== actor.id) {
        throw new ForbiddenException('فقط سازنده بانک می‌تواند آن را حذف کند');
      }
      const lockedRows = await tx.examQuestion.findMany({
        where: { question: { bankId: id }, exam: { OR: [{ isPublished: true }, { attempts: { some: {} } }] } },
        select: { questionId: true },
      });
      const locked = [...new Set(lockedRows.map((row) => row.questionId))];
      await tx.examQuestion.deleteMany({ where: { question: { bankId: id }, questionId: { notIn: locked } } });
      await tx.question.deleteMany({ where: { bankId: id, id: { notIn: locked } } });
      if (locked.length) {
        await tx.questionBank.update({ where: { id }, data: { isActive: false } });
        return { id, retired: true };
      }
      await tx.questionBank.delete({ where: { id } });
      return { id, retired: false };
    });
  }

  async deleteExam(examId: string, actor: AuthenticatedUser) {
    const exam = await this.examFor(examId, actor);
    const attempts = await this.prisma.examAttempt.findMany({ where: { examId }, select: { id: true } });
    if (attempts.length && actor.role !== Role.ADMIN && actor.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException('این آزمون شرکت‌کننده دارد؛ حذف آن و نمره‌هایش فقط از مدیر برمی‌آید');
    }
    await this.prisma.exam.delete({ where: { id: examId } });
    // Rows first, files after: attachments are not foreign keys, so a storage failure
    // here leaves a stray file rather than a paper pointing at a missing one.
    await this.attachments.removeAll(AttachmentOwnerType.EXAM, examId);
    for (const attempt of attempts) {
      await this.attachments.removeAll(AttachmentOwnerType.EXAM_ANSWER, attempt.id);
      await this.attachments.removeAll(AttachmentOwnerType.MARKED_PAPER, attempt.id);
    }
    return { id: exam.id, attempts: attempts.length };
  }

  /**
   * Staff list. The office sees every paper; a teacher sees the papers set for a
   * subject they teach in one of its classes (and any they wrote themselves before
   * setting papers became the office's job).
   */
  async exams(filter: { classId?: string; kind?: ExamKind }, actor: AuthenticatedUser) {
    const rows = await this.prisma.exam.findMany({
      where: {
        ...(filter.classId ? { OR: [{ classId: filter.classId }, { classIds: { has: filter.classId } }] } : {}),
        ...(filter.kind ? { kind: filter.kind } : {}),
      },
      include: { _count: { select: { questions: true, attempts: true } } },
      orderBy: [{ scheduledAt: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    if (actor.role !== Role.TEACHER) return rows.slice(0, 200);
    const pairs = await teachingPairs(this.prisma, actor.id);
    return rows.filter((exam) => this.teaches(exam, actor, pairs)).slice(0, 200);
  }

  /**
   * P2-11. The calendar every role reads: staff see everything they own, students and
   * parents see only published papers of their own classes.
   */
  async calendar(actor: AuthenticatedUser, from?: string, to?: string) {
    const range = {
      gte: from ? new Date(from) : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
      lte: to ? new Date(to) : new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
    };
    const scope = await this.visibleClassIds(actor);
    return this.prisma.exam.findMany({
      where: {
        AND: [{ OR: [{ scheduledAt: range }, { scheduledAt: null }] }],
        ...(scope === 'all' ? {} : { isPublished: true, OR: [{ classId: { in: scope } }, { classIds: { hasSome: scope } }] }),
      },
      select: { id: true, kind: true, title: true, classId: true, classIds: true, subjectId: true, scheduledAt: true, durationMinutes: true },
      orderBy: { scheduledAt: 'asc' },
    });
  }

  // ----------------------------------------------------------------- sitting

  /**
   * The paper as the caller may see it. A student sitting the exam never receives
   * `correctOptionId` — the answer key is stripped here, in the query, rather than
   * left to the UI to hide.
   */
  async paper(examId: string, actor: AuthenticatedUser) {
    const exam = await this.prisma.exam.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('آزمون پیدا نشد');
    const staff = await this.canMark(exam, actor);
    if (!staff) {
      if (!exam.isPublished) throw new ForbiddenException('این آزمون هنوز منتشر نشده است');
      const scope = await this.visibleClassIds(actor);
      if (scope !== 'all' && !this.classesOf(exam).some((id) => scope.includes(id))) throw new ForbiddenException('این آزمون برای کلاس شما نیست');
    }
    const questions = await this.prisma.examQuestion.findMany({
      where: { examId },
      orderBy: { sortOrder: 'asc' },
      include: { question: staff ? true : { select: STUDENT_QUESTION_SELECT } },
    });
    return { exam, questions };
  }

  async startAttempt(examId: string, actor: AuthenticatedUser) {
    if (actor.role !== Role.STUDENT) throw new ForbiddenException('تنها دانش‌آموز می‌تواند در آزمون شرکت کند');
    const { exam } = await this.paper(examId, actor);
    const existing = await this.prisma.examAttempt.findUnique({ where: { examId_studentId: { examId, studentId: actor.id } } });
    if (existing && existing.status !== ExamAttemptStatus.IN_PROGRESS) throw new BadRequestException('شما قبلاً در این آزمون شرکت کرده‌اید');
    if (exam.scheduledAt && exam.scheduledAt.getTime() > Date.now() && exam.kind === ExamKind.EXAM) {
      throw new BadRequestException('زمان برگزاری این آزمون هنوز نرسیده است');
    }
    return existing ?? this.prisma.examAttempt.create({ data: { examId, studentId: actor.id } });
  }

  /**
   * P2-7. Multiple-choice answers are marked here and now; free responses are stored
   * with a null score and wait for a teacher, which is what `SUBMITTED` means. An
   * attempt with no free response at all goes straight to `MARKED`.
   *
   * A paper set as a file has no questions: the answer is the photographed sheet,
   * the full mark is the exam's own `totalPoints`, and a teacher always marks it.
   */
  async submitAttempt(examId: string, body: SubmitAttemptDto, actor: AuthenticatedUser) {
    const attempt = await this.prisma.examAttempt.findUnique({ where: { examId_studentId: { examId, studentId: actor.id } }, include: { exam: true } });
    if (!attempt) throw new NotFoundException('شما در این آزمون شرکت نکرده‌اید');
    if (attempt.status !== ExamAttemptStatus.IN_PROGRESS) throw new BadRequestException('پاسخ‌های شما قبلاً ثبت شده است');
    const questions = await this.prisma.examQuestion.findMany({ where: { examId }, include: { question: true } });
    const byId = new Map(questions.map((row) => [row.id, row]));
    if (body.answers.some((answer) => !byId.has(answer.examQuestionId))) throw new BadRequestException('پاسخ به سؤالی خارج از این آزمون');

    const filePaper = !questions.length;
    if (filePaper && !(await this.attachments.list(AttachmentOwnerType.EXAM_ANSWER, attempt.id)).length) {
      throw new BadRequestException('این آزمون سؤال متنی ندارد؛ پیش از ثبت، تصویر پاسخ‌برگ خود را بارگذاری کنید');
    }
    const maxScore = filePaper
      ? Number(attempt.exam.totalPoints ?? DEFAULT_FILE_PAPER_POINTS)
      : questions.reduce((sum, row) => sum + Number(row.points), 0);
    let autoScore = 0;
    let needsMarking = filePaper;

    await this.prisma.$transaction(async (tx) => {
      for (const row of questions) {
        const answer = body.answers.find((item) => item.examQuestionId === row.id);
        const marked = this.autoMark(row, answer);
        if (marked.score === null) needsMarking = true;
        else autoScore += marked.score;
        await tx.examAnswer.upsert({
          where: { attemptId_examQuestionId: { attemptId: attempt.id, examQuestionId: row.id } },
          create: { attemptId: attempt.id, examQuestionId: row.id, selectedOptionId: answer?.selectedOptionId ?? null, text: answer?.text?.trim() || null, score: marked.score, isCorrect: marked.isCorrect },
          update: { selectedOptionId: answer?.selectedOptionId ?? null, text: answer?.text?.trim() || null, score: marked.score, isCorrect: marked.isCorrect },
        });
      }
      await tx.examAttempt.update({
        where: { id: attempt.id },
        data: {
          status: needsMarking ? ExamAttemptStatus.SUBMITTED : ExamAttemptStatus.MARKED,
          submittedAt: new Date(),
          markedAt: needsMarking ? null : new Date(),
          score: autoScore,
          maxScore,
        },
      });
    });

    if (!needsMarking) await this.announceResult(attempt.id);
    return this.attempt(attempt.id, actor);
  }

  /** P2-7 manual half: the teacher scores the free responses and the total is re-derived. */
  async markAttempt(attemptId: string, body: MarkAttemptDto, actor: AuthenticatedUser) {
    const attempt = await this.prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: { exam: true, answers: { include: { examQuestion: true } } },
    });
    if (!attempt) throw new NotFoundException('پاسخ‌برگ پیدا نشد');
    if (!(await this.canMark(attempt.exam, actor))) throw new ForbiddenException('این آزمون به شما تخصیص داده نشده است');
    if (attempt.status === ExamAttemptStatus.IN_PROGRESS) throw new BadRequestException('این آزمون هنوز ثبت نشده است');

    // A paper set as a file has no answer rows: the teacher gives the sheet one mark.
    if (!attempt.answers.length) return this.markWhole(attempt, body, actor);
    if (body.score !== undefined) throw new BadRequestException('نمرهٔ این آزمون از نمرهٔ سؤال‌هایش جمع زده می‌شود');

    const byId = new Map(attempt.answers.map((row) => [row.id, row]));
    for (const mark of body.answers ?? []) {
      const answer = byId.get(mark.answerId);
      if (!answer) throw new BadRequestException('پاسخی خارج از این پاسخ‌برگ');
      if (mark.score > Number(answer.examQuestion.points)) throw new BadRequestException('نمره از بارم سؤال بیشتر است');
    }

    await this.prisma.$transaction(async (tx) => {
      for (const mark of body.answers ?? []) {
        await tx.examAnswer.update({ where: { id: mark.answerId }, data: { score: mark.score, comment: mark.comment?.trim() || null } });
      }
      const answers = await tx.examAnswer.findMany({ where: { attemptId } });
      const unmarked = answers.some((row) => row.score === null);
      await tx.examAttempt.update({
        where: { id: attemptId },
        data: {
          // The total is summed from the answers, never accumulated from the payload:
          // a second marking pass must not add to the first one's result.
          score: answers.reduce((sum, row) => sum + Number(row.score ?? 0), 0),
          feedback: body.feedback?.trim() ?? attempt.feedback,
          markedById: actor.id,
          ...(unmarked ? {} : { status: ExamAttemptStatus.MARKED, markedAt: new Date() }),
        },
      });
    });

    const updated = await this.prisma.examAttempt.findUnique({ where: { id: attemptId } });
    if (updated?.status === ExamAttemptStatus.MARKED) await this.announceResult(attemptId);
    return updated;
  }

  private async markWhole(
    attempt: { id: string; maxScore: Prisma.Decimal | null; feedback: string | null },
    body: MarkAttemptDto,
    actor: AuthenticatedUser,
  ) {
    if (body.score === undefined) throw new BadRequestException('نمرهٔ پاسخ‌برگ را وارد کنید');
    if (attempt.maxScore !== null && body.score > Number(attempt.maxScore)) throw new BadRequestException('نمره از نمرهٔ کل آزمون بیشتر است');
    const updated = await this.prisma.examAttempt.update({
      where: { id: attempt.id },
      data: {
        score: body.score,
        feedback: body.feedback?.trim() ?? attempt.feedback,
        markedById: actor.id,
        status: ExamAttemptStatus.MARKED,
        markedAt: new Date(),
      },
    });
    await this.announceResult(attempt.id);
    return updated;
  }

  /** Staff view of one paper's attempts, plus who has not sat it. */
  async attempts(examId: string, actor: AuthenticatedUser) {
    const exam = await this.examFor(examId, actor, 'mark');
    const rows = await this.prisma.examAttempt.findMany({
      where: { examId },
      include: {
        student: { select: { id: true, fullName: true } },
        answers: { include: { examQuestion: { include: { question: true } } } },
      },
      orderBy: { student: { fullName: 'asc' } },
    });
    const ids = rows.map((row) => row.id);
    const [papers, answerFiles] = await Promise.all([
      this.attachments.listMany(AttachmentOwnerType.MARKED_PAPER, ids),
      this.attachments.listMany(AttachmentOwnerType.EXAM_ANSWER, ids),
    ]);
    const sat = new Set(rows.map((row) => row.studentId));
    return {
      exam,
      attempts: rows.map((row) => ({ ...row, markedPapers: papers.get(row.id) ?? [], answerFiles: answerFiles.get(row.id) ?? [] })),
      absent: (await this.classStudents(this.classesOf(exam))).filter((student) => !sat.has(student.id)),
    };
  }

  /** One attempt, for whoever may see it: the student, their parents, or staff. */
  async attempt(attemptId: string, actor: AuthenticatedUser) {
    const row = await this.prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: {
        exam: true,
        student: { select: { id: true, fullName: true } },
        answers: { include: { examQuestion: { include: { question: true } } }, orderBy: { examQuestion: { sortOrder: 'asc' } } },
      },
    });
    if (!row) throw new NotFoundException('پاسخ‌برگ پیدا نشد');
    const access = await this.attemptAccess(attemptId, actor);
    if (!access.read) throw new ForbiddenException('به این پاسخ‌برگ دسترسی ندارید');
    // A student sees the key only once the paper is marked; before that it is a leak.
    const hideKey = !(await this.canMark(row.exam, actor)) && row.status !== ExamAttemptStatus.MARKED;
    return {
      ...row,
      answers: row.answers.map((answer) => ({
        ...answer,
        examQuestion: {
          ...answer.examQuestion,
          question: hideKey ? { ...answer.examQuestion.question, correctOptionId: null, answerNote: null } : answer.examQuestion.question,
        },
      })),
      markedPapers: await this.attachments.list(AttachmentOwnerType.MARKED_PAPER, attemptId),
      answerFiles: await this.attachments.list(AttachmentOwnerType.EXAM_ANSWER, attemptId),
    };
  }

  /** A student's or parent's own results across every exam. */
  async myAttempts(actor: AuthenticatedUser) {
    const studentIds = actor.role === Role.PARENT ? await this.childIds(actor.id) : [actor.id];
    return this.prisma.examAttempt.findMany({
      where: { studentId: { in: studentIds } },
      include: { exam: true, student: { select: { id: true, fullName: true } } },
      orderBy: { startedAt: 'desc' },
      take: 200,
    });
  }

  /**
   * P2-9. Who may see or upload the marked-paper image — registered with the
   * attachments module. Students and parents may look; only staff may upload.
   */
  async attemptAccess(attemptId: string, actor: AuthenticatedUser) {
    const attempt = await this.prisma.examAttempt.findUnique({ where: { id: attemptId }, include: { exam: true } });
    if (!attempt) return { read: false, write: false };
    if (await this.canMark(attempt.exam, actor)) return { read: true, write: true };
    if (attempt.studentId === actor.id) return { read: true, write: false };
    if (actor.role === Role.PARENT) {
      const own = (await this.childIds(actor.id)).includes(attempt.studentId);
      return { read: own, write: false };
    }
    return { read: false, write: false };
  }

  /**
   * The student's photographed answers: they may add and remove them only while the
   * attempt is open — once handed in, the sheet is what the teacher marks. Everyone
   * who may read the attempt may read them.
   */
  async answerFileAccess(attemptId: string, actor: AuthenticatedUser) {
    const access = await this.attemptAccess(attemptId, actor);
    if (!access.read) return access;
    const attempt = await this.prisma.examAttempt.findUnique({ where: { id: attemptId } });
    return { read: true, write: attempt?.studentId === actor.id && attempt.status === ExamAttemptStatus.IN_PROGRESS };
  }

  // ----------------------------------------------------------------- helpers

  private autoMark(row: { points: Prisma.Decimal; question: { kind: QuestionKind; correctOptionId: string | null } }, answer?: AnswerDto) {
    if (row.question.kind !== QuestionKind.MULTIPLE_CHOICE) {
      // A free response left blank is still a free response: the teacher decides.
      return { score: null, isCorrect: null };
    }
    const isCorrect = !!answer?.selectedOptionId && answer.selectedOptionId === row.question.correctOptionId;
    return { score: isCorrect ? Number(row.points) : 0, isCorrect };
  }

  private validateQuestion(body: QuestionDto): QuestionOption[] | null {
    if (!body.text.trim()) throw new BadRequestException('صورت سؤال لازم است');
    if (body.kind !== QuestionKind.MULTIPLE_CHOICE) return null;
    const options = body.options ?? [];
    if (options.some((option) => !option.text.trim())) throw new BadRequestException('متن گزینه نباید خالی باشد');
    if (options.length < 2) throw new BadRequestException('سؤال چندگزینه‌ای حداقل دو گزینه لازم دارد');
    if (new Set(options.map((option) => option.id)).size !== options.length) throw new BadRequestException('شناسه گزینه‌ها باید یکتا باشد');
    if (!body.correctOptionId || !options.some((option) => option.id === body.correctOptionId)) {
      throw new BadRequestException('گزینه صحیح باید یکی از گزینه‌ها باشد');
    }
    return options.map((option) => ({ id: option.id, text: option.text.trim() }));
  }

  private async announceResult(attemptId: string) {
    const attempt = await this.prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: { exam: true, student: { select: { fullName: true } } },
    });
    if (!attempt) return;
    const body = `${attempt.exam.title}: ${attempt.score} از ${attempt.maxScore}`;
    await this.notifications.publish({
      userId: attempt.studentId,
      type: 'exam.result',
      title: 'نتیجه آزمون شما',
      body,
      link: '/exams',
      dedupeKey: `exam:result:${attemptId}:${attempt.studentId}`,
    });
    for (const parentId of await this.parentsOf(attempt.studentId)) {
      await this.notifications.publish({
        userId: parentId,
        type: 'exam.result',
        title: `نتیجه آزمون ${attempt.student.fullName}`,
        body,
        link: '/exams',
        dedupeKey: `exam:result:${attemptId}:${parentId}`,
        channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
      });
    }
  }

  private kindLabel(kind: ExamKind) {
    return { EXAM: 'آزمون', QUIZ: 'آزمونک', PRACTICE: 'تمرین' }[kind];
  }

  /** Admins and «کادر مدرسه» set, edit, publish and delete papers. */
  private isOffice(actor: AuthenticatedUser) {
    return actor.role === Role.ADMIN || actor.role === Role.SUPER_ADMIN || actor.role === Role.STAFF;
  }

  private canAuthor(_exam: { createdById: string }, actor: AuthenticatedUser) {
    return this.isOffice(actor);
  }

  /** Every class a paper is set for — `classIds`, or the single `classId` of an older row. */
  private classesOf(exam: { classId: string; classIds?: string[] | null }) {
    return exam.classIds?.length ? exam.classIds : [exam.classId];
  }

  /** A teacher teaches this paper's subject in one of its classes (or wrote it). */
  private teaches(
    exam: { classId: string; classIds?: string[] | null; subjectId: string | null; createdById: string },
    actor: AuthenticatedUser,
    pairs: Set<string>,
  ) {
    if (exam.createdById === actor.id) return true;
    return !!exam.subjectId && this.classesOf(exam).some((classId) => pairs.has(teachingKey(classId, exam.subjectId)));
  }

  /** Who sees the answer sheets and marks them: the office, and the subject's teacher. */
  private async canMark(
    exam: { classId: string; classIds?: string[] | null; subjectId: string | null; createdById: string },
    actor: AuthenticatedUser,
  ) {
    if (this.isOffice(actor)) return true;
    if (actor.role !== Role.TEACHER) return false;
    return this.teaches(exam, actor, await teachingPairs(this.prisma, actor.id));
  }

  private async examFor(examId: string, actor: AuthenticatedUser, need: 'author' | 'mark' = 'author') {
    const exam = await this.prisma.exam.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('آزمون پیدا نشد');
    const allowed = need === 'author' ? this.canAuthor(exam, actor) : await this.canMark(exam, actor);
    if (!allowed) throw new ForbiddenException('این آزمون به شما تخصیص داده نشده است');
    return exam;
  }

  /** `'all'` for staff; the caller's own class ids for a student or parent. */
  private async visibleClassIds(actor: AuthenticatedUser): Promise<'all' | string[]> {
    if (actor.role !== Role.STUDENT && actor.role !== Role.PARENT) return 'all';
    const studentIds = actor.role === Role.PARENT ? await this.childIds(actor.id) : [actor.id];
    const rows = await this.prisma.user.findMany({ where: { id: { in: studentIds } }, select: { classId: true } });
    return rows.flatMap((row) => (row.classId ? [row.classId] : []));
  }

  private async classStudents(classIds: string[]): Promise<{ id: string; fullName: string }[]> {
    return this.prisma.user.findMany({
      where: { classId: { in: classIds }, role: Role.STUDENT },
      select: { id: true, fullName: true },
      orderBy: { fullName: 'asc' },
    });
  }

  private async parentsOf(studentId: string): Promise<string[]> {
    const rows = await this.prisma.appRecord.findMany({ where: { sourceTable: 'public.parent_students' } });
    return rows
      .map((row) => row.payload as Record<string, unknown>)
      .filter((row) => row['student_id'] === studentId)
      .map((row) => String(row['parent_id']));
  }

  private async childIds(parentId: string): Promise<string[]> {
    const rows = await this.prisma.appRecord.findMany({ where: { sourceTable: 'public.parent_students' } });
    return rows
      .map((row) => row.payload as Record<string, unknown>)
      .filter((row) => row['parent_id'] === parentId)
      .map((row) => String(row['student_id']));
  }
}
