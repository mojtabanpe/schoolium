-- Scope the one-active-ENTRY-period partial unique index per school instead of globally.
DROP INDEX IF EXISTS "school_periods_one_active_entry";
CREATE UNIQUE INDEX "school_periods_one_active_entry"
  ON "school_periods" ("school_id", "kind")
  WHERE "kind" = 'ENTRY' AND "is_active" = true;
