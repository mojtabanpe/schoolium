-- P7-9 + P7-11: settlement duration on the commercial option, the instalment shape on
-- the issued invoice, and cheque tracking per instalment.

-- ── P7-9 ────────────────────────────────────────────────────────────────────────
-- A payment option describes a price and how long the family has to settle it. How
-- many instalments that is split into is a per-student decision made at issue time,
-- so it moves off the option and onto the invoice.
ALTER TABLE "tuition_plan_options"
  ADD COLUMN "settlement_duration_months" INTEGER NOT NULL DEFAULT 1;

-- Every existing option was issued as N invoices one month apart, so N instalments
-- and N months to settle described the same thing. Carrying the number across keeps
-- each option offering exactly the term it already offered.
UPDATE "tuition_plan_options" SET "settlement_duration_months" = GREATEST("installments", 1);

ALTER TABLE "tuition_plan_options" DROP COLUMN "installments";

-- Left NULL for everything already issued. An invoice is an agreed bill, and
-- back-filling a schedule onto one would be inventing terms nobody signed.
ALTER TABLE "invoices" ADD COLUMN "installment_number" INTEGER;
ALTER TABLE "invoices" ADD COLUMN "installment_count" INTEGER;
ALTER TABLE "invoices" ADD COLUMN "installment_interval_months" INTEGER;

-- ── P7-11 ───────────────────────────────────────────────────────────────────────
CREATE TYPE "ChequeStatus" AS ENUM ('NOT_REGISTERED', 'REGISTERED');

-- Postgres runs a Prisma migration in one transaction, and a value added to an enum
-- there cannot be *used* until it commits (the school runs Postgres 17, so adding it
-- is allowed). Nothing below references 'INVOICE_CHEQUE' — if a later migration needs
-- to write the value it adds, that has to be a separate migration file.
ALTER TYPE "AttachmentOwnerType" ADD VALUE 'INVOICE_CHEQUE';

CREATE TABLE "invoice_cheques" (
  "id" UUID NOT NULL,
  "invoice_id" UUID NOT NULL,
  "cheque_number" VARCHAR(64),
  "bank_name" VARCHAR(120),
  "due_date" DATE,
  "status" "ChequeStatus" NOT NULL DEFAULT 'NOT_REGISTERED',
  "registered_at" TIMESTAMPTZ(3),
  "registered_by_id" UUID,
  "note" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "invoice_cheques_pkey" PRIMARY KEY ("id")
);

-- One cheque per invoice: "the cheque for this instalment" is the whole concept, and
-- a second row would make "is it registered?" ambiguous.
CREATE UNIQUE INDEX "invoice_cheques_invoice_id_key" ON "invoice_cheques" ("invoice_id");
CREATE INDEX "invoice_cheques_status_due_date_idx" ON "invoice_cheques" ("status", "due_date");
CREATE INDEX "invoice_cheques_registered_by_id_idx" ON "invoice_cheques" ("registered_by_id");

ALTER TABLE "invoice_cheques"
  ADD CONSTRAINT "invoice_cheques_invoice_id_fkey"
  FOREIGN KEY ("invoice_id") REFERENCES "invoices" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The registrar is SET NULL rather than RESTRICT: a clerk who leaves the school must
-- be deletable, and losing the name is better than blocking that. `registered_at`
-- survives, so the record still says the cheque was registered and when.
ALTER TABLE "invoice_cheques"
  ADD CONSTRAINT "invoice_cheques_registered_by_id_fkey"
  FOREIGN KEY ("registered_by_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
