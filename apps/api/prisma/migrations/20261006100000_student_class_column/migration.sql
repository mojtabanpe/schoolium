-- A student sits in exactly one class: the class moves from the JSON-backed
-- `class_students` join table onto the student's own row.
ALTER TABLE "users" ADD COLUMN "class_id" UUID;
CREATE INDEX "users_class_id_idx" ON "users" ("class_id");

-- Carry existing memberships over. A student who was in several classes keeps
-- the one they were added to first.
UPDATE "users" AS u
SET "class_id" = m.class_id
FROM (
  SELECT DISTINCT ON (payload->>'student_id')
    (payload->>'student_id')::uuid AS student_id,
    (payload->>'class_id')::uuid   AS class_id
  FROM "app_records"
  WHERE "source_table" = 'public.class_students'
    AND payload->>'student_id' ~* '^[0-9a-f-]{36}$'
    AND payload->>'class_id'   ~* '^[0-9a-f-]{36}$'
  ORDER BY payload->>'student_id', payload->>'created_at' NULLS LAST
) AS m
WHERE u."id" = m.student_id;

DELETE FROM "app_records" WHERE "source_table" = 'public.class_students';
