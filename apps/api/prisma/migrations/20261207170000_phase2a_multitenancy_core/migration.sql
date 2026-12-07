-- Phase 2A: Multi-tenancy core (school_id on AppRecord, AuditLog, Notification, JobRun, Attachment)

-- Ensure a default school exists for backfilling existing single-tenant records
INSERT INTO "schools" ("id", "name", "code", "subdomain", "is_demo", "published", "created_at", "updated_at")
SELECT
  '10000000-0000-4000-8000-000000000001'::uuid,
  'مدرسه نمونه اسکولیوم (دمو)',
  'SCH-DEMO-001',
  'demo',
  true,
  true,
  NOW(),
  NOW()
WHERE NOT EXISTS (SELECT 1 FROM "schools");

-- 1. app_records: add school_id, backfill, set NOT NULL, switch PK to (school_id, source_table, source_id)
ALTER TABLE "app_records" ADD COLUMN IF NOT EXISTS "school_id" UUID;

UPDATE "app_records"
SET "school_id" = (
  SELECT "id" FROM "schools" ORDER BY "is_demo" DESC, "created_at" ASC LIMIT 1
)
WHERE "school_id" IS NULL;

ALTER TABLE "app_records" ALTER COLUMN "school_id" SET NOT NULL;
DO $$
DECLARE
  pk_name text;
BEGIN
  SELECT conname INTO pk_name
  FROM pg_constraint
  WHERE conrelid = 'app_records'::regclass AND contype = 'p';
  IF pk_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE "app_records" DROP CONSTRAINT %I', pk_name);
  END IF;
END $$;
ALTER TABLE "app_records" ADD CONSTRAINT "app_records_pkey" PRIMARY KEY ("school_id", "source_table", "source_id");
CREATE INDEX IF NOT EXISTS "app_records_school_id_source_table_idx" ON "app_records"("school_id", "source_table");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'app_records_school_id_fkey') THEN
    ALTER TABLE "app_records" ADD CONSTRAINT "app_records_school_id_fkey"
      FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 2. audit_logs
ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "school_id" UUID;
CREATE INDEX IF NOT EXISTS "audit_logs_school_id_created_at_idx" ON "audit_logs"("school_id", "created_at");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'audit_logs_school_id_fkey') THEN
    ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_school_id_fkey"
      FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 3. dashboard_notifications
ALTER TABLE "dashboard_notifications" ADD COLUMN IF NOT EXISTS "school_id" UUID;
UPDATE "dashboard_notifications" n
SET "school_id" = (
  SELECT m."school_id" FROM "school_memberships" m WHERE m."user_id" = n."user_id" ORDER BY m."created_at" ASC LIMIT 1
)
WHERE n."school_id" IS NULL;
CREATE INDEX IF NOT EXISTS "dashboard_notifications_school_id_user_id_read_at_created_at_idx"
  ON "dashboard_notifications"("school_id", "user_id", "read_at", "created_at");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dashboard_notifications_school_id_fkey') THEN
    ALTER TABLE "dashboard_notifications" ADD CONSTRAINT "dashboard_notifications_school_id_fkey"
      FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 4. job_runs
ALTER TABLE "job_runs" ADD COLUMN IF NOT EXISTS "school_id" UUID;
CREATE INDEX IF NOT EXISTS "job_runs_school_id_name_started_at_idx" ON "job_runs"("school_id", "name", "started_at");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'job_runs_school_id_fkey') THEN
    ALTER TABLE "job_runs" ADD CONSTRAINT "job_runs_school_id_fkey"
      FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 5. attachments
ALTER TABLE "attachments" ADD COLUMN IF NOT EXISTS "school_id" UUID;
UPDATE "attachments" a
SET "school_id" = (
  SELECT m."school_id" FROM "school_memberships" m WHERE m."user_id" = a."uploaded_by_id" ORDER BY m."created_at" ASC LIMIT 1
)
WHERE a."school_id" IS NULL AND a."uploaded_by_id" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "attachments_school_id_owner_type_owner_id_idx" ON "attachments"("school_id", "owner_type", "owner_id");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attachments_school_id_fkey') THEN
    ALTER TABLE "attachments" ADD CONSTRAINT "attachments_school_id_fkey"
      FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
