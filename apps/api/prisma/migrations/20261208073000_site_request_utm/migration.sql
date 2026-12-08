-- Add nullable UTM attribution columns to site_requests for conversion tracking.
ALTER TABLE "site_requests"
  ADD COLUMN "utm_source" VARCHAR(120),
  ADD COLUMN "utm_medium" VARCHAR(120),
  ADD COLUMN "utm_campaign" VARCHAR(120),
  ADD COLUMN "utm_content" VARCHAR(120),
  ADD COLUMN "utm_term" VARCHAR(120);
