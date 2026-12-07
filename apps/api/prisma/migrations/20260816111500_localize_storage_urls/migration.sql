UPDATE "app_records"
SET "payload" = replace(
  "payload"::text,
  'https://umpbnkgzeiweewklbzxv.supabase.co/storage/v1/object/public/',
  '/api/storage/public/'
)::jsonb
WHERE "payload"::text LIKE '%https://umpbnkgzeiweewklbzxv.supabase.co/storage/v1/object/public/%';
