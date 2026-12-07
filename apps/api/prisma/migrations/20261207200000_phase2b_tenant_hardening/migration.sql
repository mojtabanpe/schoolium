-- Phase 2B Hardening: Make attendance_settings per-school (id = school_id::text)
ALTER TABLE "attendance_settings"
  ALTER COLUMN "id" TYPE VARCHAR(64);

UPDATE "attendance_settings"
SET "id" = "school_id"::text
WHERE "id" = 'default'
  AND "school_id" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "attendance_settings" s2 WHERE s2."id" = "attendance_settings"."school_id"::text
  );

CREATE UNIQUE INDEX IF NOT EXISTS "attendance_settings_school_id_key"
  ON "attendance_settings"("school_id");
