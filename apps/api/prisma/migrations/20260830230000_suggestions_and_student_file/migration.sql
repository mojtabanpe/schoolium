CREATE TYPE "SuggestionCategory" AS ENUM ('EDUCATION', 'FACILITIES', 'WELFARE', 'DISCIPLINE', 'OTHER');
CREATE TYPE "SuggestionStatus" AS ENUM ('NEW', 'IN_REVIEW', 'ANSWERED', 'REJECTED');
CREATE TYPE "EnrollmentEventKind" AS ENUM ('ENROLLED', 'TRANSFERRED_IN', 'TRANSFERRED_OUT', 'PROMOTED', 'GRADUATED', 'WITHDRAWN');

CREATE TABLE "suggestions" (
  "id" UUID NOT NULL,
  "category" "SuggestionCategory" NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "body" TEXT NOT NULL,
  "is_anonymous" BOOLEAN NOT NULL DEFAULT false,
  "author_id" UUID NOT NULL,
  "status" "SuggestionStatus" NOT NULL DEFAULT 'NEW',
  "response" TEXT,
  "handled_by_id" UUID,
  "responded_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "suggestions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "suggestions_status_created_at_idx" ON "suggestions" ("status", "created_at");
CREATE INDEX "suggestions_author_id_idx" ON "suggestions" ("author_id");
CREATE INDEX "suggestions_handled_by_id_idx" ON "suggestions" ("handled_by_id");

ALTER TABLE "suggestions"
  ADD CONSTRAINT "suggestions_author_id_fkey"
  FOREIGN KEY ("author_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "suggestions"
  ADD CONSTRAINT "suggestions_handled_by_id_fkey"
  FOREIGN KEY ("handled_by_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "student_profiles" (
  "student_id" UUID NOT NULL,
  "national_id" VARCHAR(20),
  "birth_date" DATE,
  "birth_place" VARCHAR(120),
  "address" TEXT,
  "postal_code" VARCHAR(20),
  "father_name" VARCHAR(160),
  "father_phone" VARCHAR(32),
  "father_job" VARCHAR(120),
  "mother_name" VARCHAR(160),
  "mother_phone" VARCHAR(32),
  "mother_job" VARCHAR(120),
  "emergency_contact_name" VARCHAR(160),
  "emergency_contact_phone" VARCHAR(32),
  "emergency_relation" VARCHAR(80),
  "blood_type" VARCHAR(8),
  "allergies" TEXT,
  "chronic_conditions" TEXT,
  "medications" TEXT,
  "health_note" TEXT,
  "insurance_number" VARCHAR(40),
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "student_profiles_pkey" PRIMARY KEY ("student_id")
);

ALTER TABLE "student_profiles"
  ADD CONSTRAINT "student_profiles_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "enrollment_events" (
  "id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "kind" "EnrollmentEventKind" NOT NULL,
  "academic_year" VARCHAR(16),
  "class_id" UUID,
  "other_school" VARCHAR(200),
  "occurred_on" DATE NOT NULL,
  "note" TEXT,
  "recorded_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "enrollment_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "enrollment_events_student_id_occurred_on_idx" ON "enrollment_events" ("student_id", "occurred_on");
CREATE INDEX "enrollment_events_kind_idx" ON "enrollment_events" ("kind");

ALTER TABLE "enrollment_events"
  ADD CONSTRAINT "enrollment_events_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
