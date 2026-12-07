-- School entry is not a lesson: it may overlap the first bell, and it is what the
-- morning roll-up reads. Mark it as its own kind of period instead of bell zero.
CREATE TYPE "PeriodKind" AS ENUM ('ENTRY', 'CLASS');
ALTER TABLE "school_periods" ADD COLUMN "kind" "PeriodKind" NOT NULL DEFAULT 'CLASS';

-- The workflow migration seeded entry as «ورود مدرسه» at sort order 0. Keep it
-- only if nobody has since reused that slot for a lesson.
UPDATE "school_periods"
SET "kind" = 'ENTRY'
WHERE "sort_order" = 0 AND "name" = 'ورود مدرسه';

-- One active entry window at a time.
CREATE UNIQUE INDEX "school_periods_one_active_entry"
  ON "school_periods" ("kind")
  WHERE "kind" = 'ENTRY' AND "is_active";
