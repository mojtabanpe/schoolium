-- Nullable end date for time-limited trial schools (display-only; no auto lock).
ALTER TABLE "schools" ADD COLUMN "trial_ends_at" TIMESTAMPTZ(3);