CREATE TYPE "ParentMeetingStatus" AS ENUM ('REQUESTED', 'SCHEDULED', 'HELD', 'NOT_HELD', 'CANCELLED');

CREATE TABLE "parent_meeting_requests" (
  "id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "parent_id" UUID,
  "month_key" VARCHAR(7) NOT NULL,
  "absence_count" INTEGER NOT NULL,
  "threshold" INTEGER NOT NULL,
  "status" "ParentMeetingStatus" NOT NULL DEFAULT 'REQUESTED',
  "scheduled_at" TIMESTAMPTZ(3),
  "location" VARCHAR(180),
  "minutes" TEXT,
  "handled_by_id" UUID,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "parent_meeting_requests_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "parent_meeting_requests_student_id_month_key_key"
  ON "parent_meeting_requests" ("student_id", "month_key");
CREATE INDEX "parent_meeting_requests_status_scheduled_at_idx"
  ON "parent_meeting_requests" ("status", "scheduled_at");
CREATE INDEX "parent_meeting_requests_parent_id_idx" ON "parent_meeting_requests" ("parent_id");
CREATE INDEX "parent_meeting_requests_handled_by_id_idx" ON "parent_meeting_requests" ("handled_by_id");

ALTER TABLE "parent_meeting_requests"
  ADD CONSTRAINT "parent_meeting_requests_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "parent_meeting_requests"
  ADD CONSTRAINT "parent_meeting_requests_parent_id_fkey"
  FOREIGN KEY ("parent_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "parent_meeting_requests"
  ADD CONSTRAINT "parent_meeting_requests_handled_by_id_fkey"
  FOREIGN KEY ("handled_by_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
