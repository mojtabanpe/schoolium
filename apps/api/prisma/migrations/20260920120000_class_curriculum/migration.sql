-- P9-9: the curriculum of a class — which subjects it studies, and who teaches each.

CREATE TABLE "class_subjects" (
  "id" UUID NOT NULL,
  -- Plain UUIDs, not foreign keys: classes and subjects are still `app_records` rows,
  -- exactly as in `weekly_schedule_entries`.
  "class_id" UUID NOT NULL,
  "subject_id" UUID NOT NULL,
  "subject_name" VARCHAR(160),
  "teacher_id" UUID,
  "weekly_hours" INTEGER,
  "note" VARCHAR(200),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "class_subjects_pkey" PRIMARY KEY ("id")
);

-- "Who teaches maths to 10-A" has exactly one answer.
CREATE UNIQUE INDEX "class_subjects_class_id_subject_id_key" ON "class_subjects" ("class_id", "subject_id");
CREATE INDEX "class_subjects_teacher_id_idx" ON "class_subjects" ("teacher_id");
CREATE INDEX "class_subjects_subject_id_idx" ON "class_subjects" ("subject_id");

-- SET NULL, like every other staff reference: a teacher who leaves the school must be
-- deletable, and the class keeps studying the subject either way.
ALTER TABLE "class_subjects"
  ADD CONSTRAINT "class_subjects_teacher_id_fkey"
  FOREIGN KEY ("teacher_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Carry across whatever the original import left in `app_records`. Those rows were
-- never readable or writable from any screen — the table sat in the data gateway's
-- allow-list with nothing behind it — so this is the first time their contents are
-- used. They are **not** deleted: `app_records` is the lossless record of the import
-- (see README), and a payload key this INSERT does not know about would be lost with
-- them. `class_subjects` is removed from the gateway's allow-list in the same commit
-- instead, so the copy left behind cannot be written and there is one writable truth.
INSERT INTO "class_subjects" ("id", "class_id", "subject_id", "teacher_id", "created_at", "updated_at")
SELECT DISTINCT ON (valid."class_id", valid."subject_id")
       gen_random_uuid(),
       valid."class_id"::uuid,
       valid."subject_id"::uuid,
       -- Compared as text, so a malformed value is simply no match rather than a cast
       -- that raises. Only a teacher who still exists: anything else fails the foreign
       -- key and takes the whole migration with it.
       (SELECT u."id" FROM "users" u WHERE u."id"::text = valid."teacher_id"),
       CURRENT_TIMESTAMP,
       CURRENT_TIMESTAMP
FROM (
  SELECT
    payload ->> 'class_id'   AS "class_id",
    payload ->> 'subject_id' AS "subject_id",
    payload ->> 'teacher_id' AS "teacher_id"
  FROM "app_records"
  WHERE "source_table" = 'public.class_subjects'
    AND payload ->> 'class_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND payload ->> 'subject_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  -- `OFFSET 0` is an optimisation fence, and it is load-bearing. Without it Postgres
  -- may flatten this subquery into the outer one, and there is then no guarantee that
  -- the WHERE runs before the `::uuid` casts above it — one malformed id in an
  -- imported payload would abort the migration, and with it the deploy.
  OFFSET 0
) AS valid;
