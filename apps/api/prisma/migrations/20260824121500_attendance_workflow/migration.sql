CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'LATE', 'EXCUSED');
CREATE TYPE "ExcuseStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "school_periods" (
  "id" UUID NOT NULL,
  "name" VARCHAR(80) NOT NULL,
  "sort_order" INTEGER NOT NULL,
  "start_minute" INTEGER NOT NULL,
  "end_minute" INTEGER NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "school_periods_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "school_periods_minutes_check" CHECK (
    "start_minute" BETWEEN 0 AND 1439 AND
    "end_minute" BETWEEN 1 AND 1440 AND
    "end_minute" > "start_minute"
  )
);

CREATE TABLE "attendance_sessions" (
  "id" UUID NOT NULL,
  "class_id" UUID NOT NULL,
  "period_id" UUID NOT NULL,
  "date" DATE NOT NULL,
  "teacher_id" UUID,
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "attendance_sessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "attendance_records" (
  "id" UUID NOT NULL,
  "session_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "status" "AttendanceStatus" NOT NULL,
  "note" TEXT,
  "recorded_by_id" UUID NOT NULL,
  "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "absence_excuses" (
  "id" UUID NOT NULL,
  "record_id" UUID NOT NULL,
  "submitted_by_id" UUID NOT NULL,
  "reason" TEXT NOT NULL,
  "attachment_path" TEXT,
  "status" "ExcuseStatus" NOT NULL DEFAULT 'PENDING',
  "reviewed_by_id" UUID,
  "decision_note" TEXT,
  "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewed_at" TIMESTAMPTZ(3),
  CONSTRAINT "absence_excuses_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "attendance_settings" (
  "id" VARCHAR(32) NOT NULL DEFAULT 'default',
  "monthly_absence_threshold" INTEGER NOT NULL DEFAULT 3,
  "morning_cutoff_minute" INTEGER NOT NULL DEFAULT 450,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "attendance_settings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "attendance_settings_threshold_check" CHECK ("monthly_absence_threshold" BETWEEN 1 AND 100),
  CONSTRAINT "attendance_settings_cutoff_check" CHECK ("morning_cutoff_minute" BETWEEN 0 AND 1439)
);

CREATE TABLE "dashboard_notifications" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "type" VARCHAR(80) NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "body" TEXT,
  "link" TEXT,
  "dedupe_key" VARCHAR(200),
  "read_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dashboard_notifications_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "school_periods_sort_order_key" ON "school_periods"("sort_order");
CREATE INDEX "school_periods_is_active_sort_order_idx" ON "school_periods"("is_active", "sort_order");
CREATE UNIQUE INDEX "attendance_sessions_class_id_period_id_date_key" ON "attendance_sessions"("class_id", "period_id", "date");
CREATE INDEX "attendance_sessions_period_id_idx" ON "attendance_sessions"("period_id");
CREATE INDEX "attendance_sessions_teacher_id_date_idx" ON "attendance_sessions"("teacher_id", "date");
CREATE INDEX "attendance_sessions_date_class_id_idx" ON "attendance_sessions"("date", "class_id");
CREATE INDEX "attendance_sessions_created_by_id_idx" ON "attendance_sessions"("created_by_id");
CREATE UNIQUE INDEX "attendance_records_session_id_student_id_key" ON "attendance_records"("session_id", "student_id");
CREATE INDEX "attendance_records_student_id_status_recorded_at_idx" ON "attendance_records"("student_id", "status", "recorded_at");
CREATE INDEX "attendance_records_recorded_by_id_idx" ON "attendance_records"("recorded_by_id");
CREATE UNIQUE INDEX "absence_excuses_record_id_key" ON "absence_excuses"("record_id");
CREATE INDEX "absence_excuses_status_submitted_at_idx" ON "absence_excuses"("status", "submitted_at");
CREATE INDEX "absence_excuses_submitted_by_id_idx" ON "absence_excuses"("submitted_by_id");
CREATE INDEX "absence_excuses_reviewed_by_id_idx" ON "absence_excuses"("reviewed_by_id");
CREATE UNIQUE INDEX "dashboard_notifications_dedupe_key_key" ON "dashboard_notifications"("dedupe_key");
CREATE INDEX "dashboard_notifications_user_id_read_at_created_at_idx" ON "dashboard_notifications"("user_id", "read_at", "created_at");

ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "school_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "attendance_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "absence_excuses" ADD CONSTRAINT "absence_excuses_record_id_fkey" FOREIGN KEY ("record_id") REFERENCES "attendance_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "absence_excuses" ADD CONSTRAINT "absence_excuses_submitted_by_id_fkey" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "absence_excuses" ADD CONSTRAINT "absence_excuses_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "dashboard_notifications" ADD CONSTRAINT "dashboard_notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "school_periods" ("id", "name", "sort_order", "start_minute", "end_minute", "updated_at")
VALUES (gen_random_uuid(), 'ورود مدرسه', 0, 420, 450, CURRENT_TIMESTAMP);
INSERT INTO "attendance_settings" ("id", "updated_at") VALUES ('default', CURRENT_TIMESTAMP);

-- Promote valid legacy rows while retaining every original row in app_records.
WITH legacy AS (
  SELECT
    payload,
    CASE lower(payload->>'status')
      WHEN 'present' THEN 'PRESENT'::"AttendanceStatus"
      WHEN 'absent' THEN 'ABSENT'::"AttendanceStatus"
      WHEN 'late' THEN 'LATE'::"AttendanceStatus"
      WHEN 'excused' THEN 'EXCUSED'::"AttendanceStatus"
    END AS status
  FROM "app_records"
  WHERE "source_table" = 'public.attendance'
), valid AS (
  SELECT legacy.*
  FROM legacy
  JOIN "users" student ON student.id = CASE
    WHEN payload->>'student_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      THEN (payload->>'student_id')::uuid
  END
  WHERE status IS NOT NULL
    AND payload->>'class_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    AND payload->>'date' ~ '^\d{4}-\d{2}-\d{2}$'
), sessions AS (
  SELECT DISTINCT
    gen_random_uuid() AS id,
    (payload->>'class_id')::uuid AS class_id,
    (SELECT id FROM "school_periods" WHERE sort_order = 0) AS period_id,
    (payload->>'date')::date AS date,
    (SELECT id FROM "users" WHERE role IN ('SUPER_ADMIN', 'ADMIN') ORDER BY created_at LIMIT 1) AS actor_id
  FROM valid
)
INSERT INTO "attendance_sessions" ("id", "class_id", "period_id", "date", "created_by_id", "updated_at")
SELECT id, class_id, period_id, date, actor_id, CURRENT_TIMESTAMP FROM sessions
WHERE actor_id IS NOT NULL
ON CONFLICT ("class_id", "period_id", "date") DO NOTHING;

WITH legacy AS (
  SELECT
    payload,
    CASE lower(payload->>'status')
      WHEN 'present' THEN 'PRESENT'::"AttendanceStatus"
      WHEN 'absent' THEN 'ABSENT'::"AttendanceStatus"
      WHEN 'late' THEN 'LATE'::"AttendanceStatus"
      WHEN 'excused' THEN 'EXCUSED'::"AttendanceStatus"
    END AS status
  FROM "app_records"
  WHERE "source_table" = 'public.attendance'
), valid AS (
  SELECT legacy.*
  FROM legacy
  JOIN "users" student ON student.id = CASE
    WHEN payload->>'student_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      THEN (payload->>'student_id')::uuid
  END
  WHERE status IS NOT NULL
    AND payload->>'class_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    AND payload->>'date' ~ '^\d{4}-\d{2}-\d{2}$'
)
INSERT INTO "attendance_records" ("id", "session_id", "student_id", "status", "note", "recorded_by_id", "recorded_at", "updated_at")
SELECT
  gen_random_uuid(), session.id, (valid.payload->>'student_id')::uuid, valid.status,
  NULLIF(valid.payload->>'note', ''), session.created_by_id,
  CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM valid
JOIN "attendance_sessions" session
  ON session.class_id = (valid.payload->>'class_id')::uuid
 AND session.date = (valid.payload->>'date')::date
 AND session.period_id = (SELECT id FROM "school_periods" WHERE sort_order = 0)
ON CONFLICT ("session_id", "student_id") DO NOTHING;
