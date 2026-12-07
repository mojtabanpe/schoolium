CREATE TABLE "student_risk_scores" (
  "student_id" UUID NOT NULL,
  "score" INTEGER NOT NULL,
  "band" VARCHAR(16) NOT NULL,
  "previous_score" INTEGER,
  "factors" JSONB NOT NULL,
  "computed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "alerted_at" TIMESTAMPTZ(3),
  CONSTRAINT "student_risk_scores_pkey" PRIMARY KEY ("student_id")
);

CREATE INDEX "student_risk_scores_score_idx" ON "student_risk_scores" ("score");
CREATE INDEX "student_risk_scores_band_computed_at_idx" ON "student_risk_scores" ("band", "computed_at");

ALTER TABLE "student_risk_scores"
  ADD CONSTRAINT "student_risk_scores_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
