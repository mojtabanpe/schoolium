CREATE TYPE "BillingItemKind" AS ENUM ('SETUP', 'SUPPORT', 'EXTRA');
CREATE TYPE "BillingItemStatus" AS ENUM ('PENDING', 'PAID', 'CANCELLED');

CREATE TABLE "billing_items" (
  "id" UUID NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "description" TEXT,
  "kind" "BillingItemKind" NOT NULL DEFAULT 'SETUP',
  "amount" DECIMAL(14,2) NOT NULL,
  "due_date" DATE,
  "status" "BillingItemStatus" NOT NULL DEFAULT 'PENDING',
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "billing_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "billing_items_status_due_date_idx" ON "billing_items" ("status", "due_date");

CREATE TABLE "billing_payments" (
  "id" UUID NOT NULL,
  "item_id" UUID,
  "amount" DECIMAL(14,2) NOT NULL,
  "paid_at" DATE NOT NULL,
  "method" VARCHAR(60),
  "reference" VARCHAR(120),
  "note" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "billing_payments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "billing_payments_paid_at_idx" ON "billing_payments" ("paid_at");
CREATE INDEX "billing_payments_item_id_idx" ON "billing_payments" ("item_id");

ALTER TABLE "billing_payments"
  ADD CONSTRAINT "billing_payments_item_id_fkey"
  FOREIGN KEY ("item_id") REFERENCES "billing_items" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "billing_subscription" (
  "id" VARCHAR(32) NOT NULL DEFAULT 'default',
  "title" VARCHAR(180) NOT NULL DEFAULT 'پشتیبانی و میزبانی',
  "amount" DECIMAL(14,2) NOT NULL,
  "period_months" INTEGER NOT NULL DEFAULT 12,
  "next_due_date" DATE,
  "note" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "billing_subscription_pkey" PRIMARY KEY ("id")
);
