-- A class-only material may be shared with several classes at once (the school
-- files the same handout for every section of a grade). The single `class_id`
-- becomes a list; existing rows keep their one class.
ALTER TABLE "course_materials" ADD COLUMN "class_ids" VARCHAR(64)[] DEFAULT ARRAY[]::VARCHAR(64)[];
UPDATE "course_materials" SET "class_ids" = ARRAY["class_id"] WHERE "class_id" IS NOT NULL;
DROP INDEX "course_materials_class_id_idx";
ALTER TABLE "course_materials" DROP COLUMN "class_id";
CREATE INDEX "course_materials_class_ids_idx" ON "course_materials" USING GIN ("class_ids");

-- Teachers read the repository; only the office files into it. `syncPermissions`
-- never revokes, so the default grant is withdrawn here.
DELETE FROM "role_permissions" WHERE "role" = 'TEACHER' AND "permission_key" = 'manage_materials';
