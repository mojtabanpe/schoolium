CREATE TYPE "AttachmentOwnerType" AS ENUM (
  'ABSENCE_EXCUSE', 'ASSIGNMENT_SUBMISSION', 'MARKED_PAPER', 'STUDENT_DOCUMENT', 'CONSENT_FORM'
);

CREATE TABLE "attachments" (
  "id" UUID NOT NULL,
  "owner_type" "AttachmentOwnerType" NOT NULL,
  "owner_id" VARCHAR(64) NOT NULL,
  "bucket" VARCHAR(80),
  "path" TEXT,
  "url" TEXT,
  "file_name" VARCHAR(255) NOT NULL,
  "mime_type" VARCHAR(160),
  "size_bytes" INTEGER,
  "uploaded_by_id" UUID,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "attachments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "attachments_owner_type_owner_id_idx" ON "attachments" ("owner_type", "owner_id");
CREATE INDEX "attachments_uploaded_by_id_idx" ON "attachments" ("uploaded_by_id");

ALTER TABLE "attachments"
  ADD CONSTRAINT "attachments_uploaded_by_id_fkey"
  FOREIGN KEY ("uploaded_by_id") REFERENCES "users" ("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Excuses carried a single URL column before attachments existed. Move those files in
-- rather than leaving the old evidence unreachable, then drop the column so there is
-- one place a file can live.
INSERT INTO "attachments" (
  "id", "owner_type", "owner_id", "url", "file_name", "uploaded_by_id", "created_at"
)
SELECT
  gen_random_uuid(),
  'ABSENCE_EXCUSE',
  "id"::text,
  "attachment_path",
  COALESCE(NULLIF(regexp_replace("attachment_path", '^.*/', ''), ''), 'مدرک'),
  "submitted_by_id",
  "submitted_at"
FROM "absence_excuses"
WHERE "attachment_path" IS NOT NULL AND "attachment_path" <> '';

ALTER TABLE "absence_excuses" DROP COLUMN "attachment_path";
