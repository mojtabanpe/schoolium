-- CreateTable
CREATE TABLE "legacy_supabase_rows" (
    "source_table" VARCHAR(160) NOT NULL,
    "source_id" VARCHAR(160) NOT NULL,
    "payload" JSONB NOT NULL,
    "imported_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "legacy_supabase_rows_pkey" PRIMARY KEY ("source_table","source_id")
);

-- CreateIndex
CREATE INDEX "legacy_supabase_rows_source_table_idx" ON "legacy_supabase_rows"("source_table");
