CREATE TABLE "tuition_plan_options" (
  "id" UUID NOT NULL,
  "plan_id" UUID NOT NULL,
  "title" VARCHAR(80) NOT NULL,
  "amount" DECIMAL(12,0) NOT NULL,
  "installments" INTEGER NOT NULL DEFAULT 1,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "tuition_plan_options_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "tuition_plan_options_plan_id_title_key"
  ON "tuition_plan_options" ("plan_id", "title");
CREATE INDEX "tuition_plan_options_plan_id_is_active_sort_order_idx"
  ON "tuition_plan_options" ("plan_id", "is_active", "sort_order");

ALTER TABLE "tuition_plan_options"
  ADD CONSTRAINT "tuition_plan_options_plan_id_fkey"
  FOREIGN KEY ("plan_id") REFERENCES "tuition_plans" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Every legacy plan becomes one equivalent option before its old price columns go.
INSERT INTO "tuition_plan_options" (
  "id", "plan_id", "title", "amount", "installments", "sort_order",
  "is_active", "created_at", "updated_at"
)
SELECT
  gen_random_uuid(),
  "id",
  CASE WHEN "installments" = 1 THEN 'نقدی' ELSE "installments"::text || ' قسطی' END,
  "amount",
  "installments",
  0,
  "is_active",
  "created_at",
  "updated_at"
FROM "tuition_plans";

ALTER TABLE "invoices" ADD COLUMN "plan_option_id" UUID;

-- Preserve which legacy price produced every existing plan-backed invoice.
UPDATE "invoices" AS invoice
SET "plan_option_id" = option_row."id"
FROM "tuition_plan_options" AS option_row
WHERE option_row."plan_id" = invoice."plan_id";

CREATE INDEX "invoices_plan_option_id_idx" ON "invoices" ("plan_option_id");
ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_plan_option_id_fkey"
  FOREIGN KEY ("plan_option_id") REFERENCES "tuition_plan_options" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "tuition_plans" DROP COLUMN "amount";
ALTER TABLE "tuition_plans" DROP COLUMN "installments";
