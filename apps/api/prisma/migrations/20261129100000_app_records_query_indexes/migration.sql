-- Speed up DataService JSONB pushdown queries on app_records.
-- 1. General containment index for `payload @> {...}::jsonb` filters across all tables.
CREATE INDEX IF NOT EXISTS "app_records_payload_gin_idx"
  ON "app_records" USING GIN ("payload" jsonb_path_ops);

-- 2. Partial B-tree indexes for the two largest hot tables (~90% of app_records rows).
CREATE INDEX IF NOT EXISTS "app_records_meeting_messages_meeting_id_idx"
  ON "app_records" (("payload"->>'meeting_id'))
  WHERE "source_table" = 'public.meeting_messages';

CREATE INDEX IF NOT EXISTS "app_records_meeting_sessions_meeting_id_idx"
  ON "app_records" (("payload"->>'meeting_id'))
  WHERE "source_table" = 'public.meeting_sessions';

CREATE INDEX IF NOT EXISTS "app_records_meeting_sessions_meeting_slug_idx"
  ON "app_records" (("payload"->>'meeting_slug'))
  WHERE "source_table" = 'public.meeting_sessions';
