-- P14-5. Subjects whose empty folder the «مخزن درسی» shelf no longer shows.
CREATE TABLE IF NOT EXISTS "material_hidden_subjects" (
    "subject_id" VARCHAR(64) NOT NULL,
    "hidden_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "material_hidden_subjects_pkey" PRIMARY KEY ("subject_id")
);
