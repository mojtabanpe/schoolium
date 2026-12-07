CREATE TYPE "QuestionKind" AS ENUM ('MULTIPLE_CHOICE', 'FREE_RESPONSE');
CREATE TYPE "ExamKind" AS ENUM ('EXAM', 'QUIZ', 'PRACTICE');
CREATE TYPE "ExamAttemptStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED', 'MARKED');

CREATE TABLE "question_banks" (
  "id" UUID NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "subject_id" UUID,
  "description" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "owner_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "question_banks_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "question_banks_is_active_title_idx" ON "question_banks" ("is_active", "title");
CREATE INDEX "question_banks_owner_id_idx" ON "question_banks" ("owner_id");

ALTER TABLE "question_banks"
  ADD CONSTRAINT "question_banks_owner_id_fkey"
  FOREIGN KEY ("owner_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "questions" (
  "id" UUID NOT NULL,
  "bank_id" UUID NOT NULL,
  "kind" "QuestionKind" NOT NULL,
  "text" TEXT NOT NULL,
  "options" JSONB,
  "correct_option_id" VARCHAR(40),
  "answer_note" TEXT,
  "topic" VARCHAR(120),
  "default_points" DECIMAL(6,2) NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "questions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "questions_bank_id_kind_idx" ON "questions" ("bank_id", "kind");
CREATE INDEX "questions_topic_idx" ON "questions" ("topic");
CREATE INDEX "questions_created_by_id_idx" ON "questions" ("created_by_id");

ALTER TABLE "questions"
  ADD CONSTRAINT "questions_bank_id_fkey"
  FOREIGN KEY ("bank_id") REFERENCES "question_banks" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "questions"
  ADD CONSTRAINT "questions_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "exams" (
  "id" UUID NOT NULL,
  "kind" "ExamKind" NOT NULL DEFAULT 'EXAM',
  "title" VARCHAR(180) NOT NULL,
  "class_id" UUID NOT NULL,
  "subject_id" UUID,
  "scheduled_at" TIMESTAMPTZ(3),
  "duration_minutes" INTEGER,
  "is_published" BOOLEAN NOT NULL DEFAULT false,
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "exams_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "exams_class_id_scheduled_at_idx" ON "exams" ("class_id", "scheduled_at");
CREATE INDEX "exams_kind_is_published_idx" ON "exams" ("kind", "is_published");
CREATE INDEX "exams_created_by_id_idx" ON "exams" ("created_by_id");

ALTER TABLE "exams"
  ADD CONSTRAINT "exams_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "exam_questions" (
  "id" UUID NOT NULL,
  "exam_id" UUID NOT NULL,
  "question_id" UUID NOT NULL,
  "sort_order" INTEGER NOT NULL,
  "points" DECIMAL(6,2) NOT NULL,
  CONSTRAINT "exam_questions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "exam_questions_exam_id_question_id_key" ON "exam_questions" ("exam_id", "question_id");
CREATE UNIQUE INDEX "exam_questions_exam_id_sort_order_key" ON "exam_questions" ("exam_id", "sort_order");
CREATE INDEX "exam_questions_question_id_idx" ON "exam_questions" ("question_id");

ALTER TABLE "exam_questions"
  ADD CONSTRAINT "exam_questions_exam_id_fkey"
  FOREIGN KEY ("exam_id") REFERENCES "exams" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "exam_questions"
  ADD CONSTRAINT "exam_questions_question_id_fkey"
  FOREIGN KEY ("question_id") REFERENCES "questions" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "exam_attempts" (
  "id" UUID NOT NULL,
  "exam_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "status" "ExamAttemptStatus" NOT NULL DEFAULT 'IN_PROGRESS',
  "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "submitted_at" TIMESTAMPTZ(3),
  "marked_at" TIMESTAMPTZ(3),
  "marked_by_id" UUID,
  "score" DECIMAL(6,2),
  "max_score" DECIMAL(6,2),
  "feedback" TEXT,
  CONSTRAINT "exam_attempts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "exam_attempts_exam_id_student_id_key" ON "exam_attempts" ("exam_id", "student_id");
CREATE INDEX "exam_attempts_student_id_status_idx" ON "exam_attempts" ("student_id", "status");
CREATE INDEX "exam_attempts_marked_by_id_idx" ON "exam_attempts" ("marked_by_id");

ALTER TABLE "exam_attempts"
  ADD CONSTRAINT "exam_attempts_exam_id_fkey"
  FOREIGN KEY ("exam_id") REFERENCES "exams" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "exam_attempts"
  ADD CONSTRAINT "exam_attempts_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "exam_attempts"
  ADD CONSTRAINT "exam_attempts_marked_by_id_fkey"
  FOREIGN KEY ("marked_by_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "exam_answers" (
  "id" UUID NOT NULL,
  "attempt_id" UUID NOT NULL,
  "exam_question_id" UUID NOT NULL,
  "selected_option_id" VARCHAR(40),
  "text" TEXT,
  "score" DECIMAL(6,2),
  "is_correct" BOOLEAN,
  "comment" TEXT,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "exam_answers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "exam_answers_attempt_id_exam_question_id_key" ON "exam_answers" ("attempt_id", "exam_question_id");
CREATE INDEX "exam_answers_exam_question_id_idx" ON "exam_answers" ("exam_question_id");

ALTER TABLE "exam_answers"
  ADD CONSTRAINT "exam_answers_attempt_id_fkey"
  FOREIGN KEY ("attempt_id") REFERENCES "exam_attempts" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "exam_answers"
  ADD CONSTRAINT "exam_answers_exam_question_id_fkey"
  FOREIGN KEY ("exam_question_id") REFERENCES "exam_questions" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
