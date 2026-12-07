-- Phase 9: the course-material repository (P9-5) and person-to-person suggestions (P9-6).

-- ── P9-5 ────────────────────────────────────────────────────────────────────────
CREATE TYPE "MaterialAudience" AS ENUM ('PUBLIC', 'CLASS', 'STAFF');

-- Postgres will not let a value added to an enum be *used* in the same transaction a
-- Prisma migration runs in, so nothing below writes 'COURSE_MATERIAL'. The first row
-- carrying it is written by the application, long after this commits.
ALTER TYPE "AttachmentOwnerType" ADD VALUE 'COURSE_MATERIAL';

CREATE TABLE "course_materials" (
  "id" UUID NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "description" TEXT,
  -- Not UUID columns: subjects and classes are still `app_records` rows keyed by their
  -- source id, exactly like `attendance_sessions.class_id`.
  "subject_id" VARCHAR(64),
  "subject_name" VARCHAR(160),
  "class_id" VARCHAR(64),
  "audience" "MaterialAudience" NOT NULL DEFAULT 'PUBLIC',
  "uploaded_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "course_materials_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "course_materials_audience_created_at_idx" ON "course_materials" ("audience", "created_at");
CREATE INDEX "course_materials_subject_id_idx" ON "course_materials" ("subject_id");
CREATE INDEX "course_materials_class_id_idx" ON "course_materials" ("class_id");
CREATE INDEX "course_materials_uploaded_by_id_idx" ON "course_materials" ("uploaded_by_id");

ALTER TABLE "course_materials"
  ADD CONSTRAINT "course_materials_uploaded_by_id_fkey"
  FOREIGN KEY ("uploaded_by_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── P9-6 ────────────────────────────────────────────────────────────────────────
-- NULL keeps every existing row exactly what it was: a suggestion addressed to the
-- school, read by whoever holds `manage_suggestions`.
ALTER TABLE "suggestions" ADD COLUMN "recipient_id" UUID;

CREATE INDEX "suggestions_recipient_id_idx" ON "suggestions" ("recipient_id");

-- CASCADE, like the author: deleting someone removes the messages addressed to them
-- rather than leaving a thread pointing at a person who no longer exists.
ALTER TABLE "suggestions"
  ADD CONSTRAINT "suggestions_recipient_id_fkey"
  FOREIGN KEY ("recipient_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
