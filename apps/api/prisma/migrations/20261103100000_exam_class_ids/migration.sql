-- A joint exam: one paper set for several classes.
ALTER TABLE "exams" ADD COLUMN IF NOT EXISTS "class_ids" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[];
UPDATE "exams" SET "class_ids" = ARRAY["class_id"] WHERE cardinality("class_ids") = 0;
CREATE INDEX IF NOT EXISTS "exams_class_ids_idx" ON "exams" USING GIN ("class_ids");
