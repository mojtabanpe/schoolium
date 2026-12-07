CREATE TYPE "JobRunStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

CREATE TABLE "job_runs" (
  "id" UUID NOT NULL,
  "name" VARCHAR(80) NOT NULL,
  "status" "JobRunStatus" NOT NULL DEFAULT 'RUNNING',
  "detail" TEXT,
  "error" TEXT,
  "triggered_by" UUID,
  "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finished_at" TIMESTAMPTZ(3),
  CONSTRAINT "job_runs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "job_runs_name_started_at_idx" ON "job_runs" ("name", "started_at");
CREATE INDEX "job_runs_status_idx" ON "job_runs" ("status");
