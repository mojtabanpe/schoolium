CREATE TABLE "weekly_schedule_entries" (
  "id" UUID NOT NULL,
  "class_id" UUID NOT NULL,
  "weekday" INTEGER NOT NULL,
  "period_id" UUID NOT NULL,
  "subject_id" UUID,
  "teacher_id" UUID,
  "note" VARCHAR(200),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "weekly_schedule_entries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "weekly_schedule_entries_class_id_weekday_period_id_key"
  ON "weekly_schedule_entries" ("class_id", "weekday", "period_id");
CREATE INDEX "weekly_schedule_entries_teacher_id_weekday_idx"
  ON "weekly_schedule_entries" ("teacher_id", "weekday");
CREATE INDEX "weekly_schedule_entries_period_id_idx" ON "weekly_schedule_entries" ("period_id");

ALTER TABLE "weekly_schedule_entries"
  ADD CONSTRAINT "weekly_schedule_entries_period_id_fkey"
  FOREIGN KEY ("period_id") REFERENCES "school_periods" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "weekly_schedule_entries"
  ADD CONSTRAINT "weekly_schedule_entries_teacher_id_fkey"
  FOREIGN KEY ("teacher_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
