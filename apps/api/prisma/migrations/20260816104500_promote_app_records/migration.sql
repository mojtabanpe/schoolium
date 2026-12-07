ALTER TABLE "legacy_supabase_rows" RENAME TO "app_records";
ALTER INDEX "legacy_supabase_rows_source_table_idx" RENAME TO "app_records_source_table_idx";
