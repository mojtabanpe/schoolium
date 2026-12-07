CREATE TYPE "GradeKind" AS ENUM ('SIMPLE', 'RUBRIC');

CREATE TABLE "assignment_submissions" (
  "id" UUID NOT NULL,
  "assignment_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "text" TEXT,
  "is_late" BOOLEAN NOT NULL DEFAULT false,
  "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "assignment_submissions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "assignment_submissions_assignment_id_student_id_key"
  ON "assignment_submissions" ("assignment_id", "student_id");
CREATE INDEX "assignment_submissions_student_id_submitted_at_idx"
  ON "assignment_submissions" ("student_id", "submitted_at");
CREATE INDEX "assignment_submissions_assignment_id_is_late_idx"
  ON "assignment_submissions" ("assignment_id", "is_late");

ALTER TABLE "assignment_submissions"
  ADD CONSTRAINT "assignment_submissions_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "rubrics" (
  "id" UUID NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "description" TEXT,
  "subject_id" UUID,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "rubrics_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "rubrics_is_active_title_idx" ON "rubrics" ("is_active", "title");
CREATE INDEX "rubrics_created_by_id_idx" ON "rubrics" ("created_by_id");

ALTER TABLE "rubrics"
  ADD CONSTRAINT "rubrics_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "rubric_criteria" (
  "id" UUID NOT NULL,
  "rubric_id" UUID NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "description" TEXT,
  "max_score" DECIMAL(6,2) NOT NULL,
  "sort_order" INTEGER NOT NULL,
  CONSTRAINT "rubric_criteria_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "rubric_criteria_rubric_id_sort_order_key"
  ON "rubric_criteria" ("rubric_id", "sort_order");

ALTER TABLE "rubric_criteria"
  ADD CONSTRAINT "rubric_criteria_rubric_id_fkey"
  FOREIGN KEY ("rubric_id") REFERENCES "rubrics" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "submission_grades" (
  "id" UUID NOT NULL,
  "submission_id" UUID NOT NULL,
  "kind" "GradeKind" NOT NULL DEFAULT 'SIMPLE',
  "score" DECIMAL(6,2) NOT NULL,
  "max_score" DECIMAL(6,2) NOT NULL,
  "feedback" TEXT,
  "graded_by_id" UUID NOT NULL,
  "graded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "submission_grades_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "submission_grades_submission_id_key" ON "submission_grades" ("submission_id");
CREATE INDEX "submission_grades_graded_by_id_graded_at_idx" ON "submission_grades" ("graded_by_id", "graded_at");

ALTER TABLE "submission_grades"
  ADD CONSTRAINT "submission_grades_submission_id_fkey"
  FOREIGN KEY ("submission_id") REFERENCES "assignment_submissions" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "submission_grades"
  ADD CONSTRAINT "submission_grades_graded_by_id_fkey"
  FOREIGN KEY ("graded_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "submission_criterion_scores" (
  "id" UUID NOT NULL,
  "grade_id" UUID NOT NULL,
  "criterion_id" UUID NOT NULL,
  "score" DECIMAL(6,2) NOT NULL,
  "comment" TEXT,
  CONSTRAINT "submission_criterion_scores_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "submission_criterion_scores_grade_id_criterion_id_key"
  ON "submission_criterion_scores" ("grade_id", "criterion_id");
CREATE INDEX "submission_criterion_scores_criterion_id_idx"
  ON "submission_criterion_scores" ("criterion_id");

ALTER TABLE "submission_criterion_scores"
  ADD CONSTRAINT "submission_criterion_scores_grade_id_fkey"
  FOREIGN KEY ("grade_id") REFERENCES "submission_grades" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "submission_criterion_scores"
  ADD CONSTRAINT "submission_criterion_scores_criterion_id_fkey"
  FOREIGN KEY ("criterion_id") REFERENCES "rubric_criteria" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "assignment_rubrics" (
  "assignment_id" UUID NOT NULL,
  "rubric_id" UUID NOT NULL,
  "attached_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "assignment_rubrics_pkey" PRIMARY KEY ("assignment_id")
);

CREATE INDEX "assignment_rubrics_rubric_id_idx" ON "assignment_rubrics" ("rubric_id");
CREATE INDEX "assignment_rubrics_attached_by_id_idx" ON "assignment_rubrics" ("attached_by_id");

ALTER TABLE "assignment_rubrics"
  ADD CONSTRAINT "assignment_rubrics_rubric_id_fkey"
  FOREIGN KEY ("rubric_id") REFERENCES "rubrics" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assignment_rubrics"
  ADD CONSTRAINT "assignment_rubrics_attached_by_id_fkey"
  FOREIGN KEY ("attached_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
