ALTER TYPE "AttachmentOwnerType" ADD VALUE 'EXAM';
ALTER TYPE "AttachmentOwnerType" ADD VALUE 'ASSIGNMENT';
ALTER TYPE "AttachmentOwnerType" ADD VALUE 'LESSON_REPOSITORY';
ALTER TABLE "suggestions" ADD COLUMN "approved_at" TIMESTAMPTZ(3), ADD COLUMN "approved_by_id" UUID;
CREATE INDEX "suggestions_recipient_id_approved_at_idx" ON "suggestions" ("recipient_id", "approved_at");
