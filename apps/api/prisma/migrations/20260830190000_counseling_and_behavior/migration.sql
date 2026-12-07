CREATE TYPE "CounselingAppointmentStatus" AS ENUM ('REQUESTED', 'CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW');
CREATE TYPE "BehaviorReportKind" AS ENUM ('DISCIPLINARY', 'ACADEMIC', 'WELLBEING');

CREATE TABLE "counselor_availability" (
  "id" UUID NOT NULL,
  "counselor_id" UUID NOT NULL,
  "weekday" INTEGER NOT NULL,
  "start_minute" INTEGER NOT NULL,
  "end_minute" INTEGER NOT NULL,
  "slot_minutes" INTEGER NOT NULL DEFAULT 30,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "counselor_availability_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "counselor_availability_counselor_id_weekday_start_minute_key"
  ON "counselor_availability" ("counselor_id", "weekday", "start_minute");
CREATE INDEX "counselor_availability_is_active_weekday_idx"
  ON "counselor_availability" ("is_active", "weekday");

ALTER TABLE "counselor_availability"
  ADD CONSTRAINT "counselor_availability_counselor_id_fkey"
  FOREIGN KEY ("counselor_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "counseling_appointments" (
  "id" UUID NOT NULL,
  "counselor_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "requested_by_id" UUID NOT NULL,
  "availability_id" UUID,
  "starts_at" TIMESTAMPTZ(3) NOT NULL,
  "ends_at" TIMESTAMPTZ(3) NOT NULL,
  "status" "CounselingAppointmentStatus" NOT NULL DEFAULT 'REQUESTED',
  "topic" VARCHAR(200),
  "private_note" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "counseling_appointments_pkey" PRIMARY KEY ("id")
);

-- The slot lock: two families pressing "book" at the same second cannot both win.
CREATE UNIQUE INDEX "counseling_appointments_counselor_id_starts_at_key"
  ON "counseling_appointments" ("counselor_id", "starts_at");
CREATE INDEX "counseling_appointments_student_id_starts_at_idx"
  ON "counseling_appointments" ("student_id", "starts_at");
CREATE INDEX "counseling_appointments_status_starts_at_idx"
  ON "counseling_appointments" ("status", "starts_at");
CREATE INDEX "counseling_appointments_requested_by_id_idx" ON "counseling_appointments" ("requested_by_id");
CREATE INDEX "counseling_appointments_availability_id_idx" ON "counseling_appointments" ("availability_id");

ALTER TABLE "counseling_appointments"
  ADD CONSTRAINT "counseling_appointments_counselor_id_fkey"
  FOREIGN KEY ("counselor_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "counseling_appointments"
  ADD CONSTRAINT "counseling_appointments_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "counseling_appointments"
  ADD CONSTRAINT "counseling_appointments_requested_by_id_fkey"
  FOREIGN KEY ("requested_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "counseling_appointments"
  ADD CONSTRAINT "counseling_appointments_availability_id_fkey"
  FOREIGN KEY ("availability_id") REFERENCES "counselor_availability" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "counseling_threads" (
  "id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "counselor_id" UUID NOT NULL,
  "subject" VARCHAR(180) NOT NULL,
  "is_closed" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "counseling_threads_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "counseling_threads_student_id_updated_at_idx" ON "counseling_threads" ("student_id", "updated_at");
CREATE INDEX "counseling_threads_counselor_id_is_closed_idx" ON "counseling_threads" ("counselor_id", "is_closed");

ALTER TABLE "counseling_threads"
  ADD CONSTRAINT "counseling_threads_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "counseling_threads"
  ADD CONSTRAINT "counseling_threads_counselor_id_fkey"
  FOREIGN KEY ("counselor_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "counseling_messages" (
  "id" UUID NOT NULL,
  "thread_id" UUID NOT NULL,
  "sender_id" UUID NOT NULL,
  "body" TEXT NOT NULL,
  "read_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "counseling_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "counseling_messages_thread_id_created_at_idx" ON "counseling_messages" ("thread_id", "created_at");
CREATE INDEX "counseling_messages_sender_id_idx" ON "counseling_messages" ("sender_id");

ALTER TABLE "counseling_messages"
  ADD CONSTRAINT "counseling_messages_thread_id_fkey"
  FOREIGN KEY ("thread_id") REFERENCES "counseling_threads" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "counseling_messages"
  ADD CONSTRAINT "counseling_messages_sender_id_fkey"
  FOREIGN KEY ("sender_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "behavior_reports" (
  "id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "kind" "BehaviorReportKind" NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "body" TEXT NOT NULL,
  "severity" INTEGER NOT NULL DEFAULT 1,
  "class_id" UUID,
  "occurred_on" DATE NOT NULL,
  "reported_by_id" UUID NOT NULL,
  "shared_at" TIMESTAMPTZ(3),
  "acknowledged_at" TIMESTAMPTZ(3),
  "acknowledged_by_id" UUID,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "behavior_reports_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "behavior_reports_student_id_occurred_on_idx" ON "behavior_reports" ("student_id", "occurred_on");
CREATE INDEX "behavior_reports_kind_severity_idx" ON "behavior_reports" ("kind", "severity");
CREATE INDEX "behavior_reports_reported_by_id_idx" ON "behavior_reports" ("reported_by_id");

ALTER TABLE "behavior_reports"
  ADD CONSTRAINT "behavior_reports_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "behavior_reports"
  ADD CONSTRAINT "behavior_reports_reported_by_id_fkey"
  FOREIGN KEY ("reported_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
