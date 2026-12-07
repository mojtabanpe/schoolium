CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED');
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'BANK_TRANSFER', 'CARD', 'CHEQUE', 'WAIVER');

CREATE TABLE "tuition_plans" (
  "id" UUID NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "academic_year" VARCHAR(16) NOT NULL,
  "study_field_id" UUID,
  "amount" DECIMAL(12,0) NOT NULL,
  "installments" INTEGER NOT NULL DEFAULT 1,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "tuition_plans_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "tuition_plans_is_active_academic_year_idx" ON "tuition_plans" ("is_active", "academic_year");
CREATE INDEX "tuition_plans_created_by_id_idx" ON "tuition_plans" ("created_by_id");

ALTER TABLE "tuition_plans"
  ADD CONSTRAINT "tuition_plans_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "invoices" (
  "id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "plan_id" UUID,
  "title" VARCHAR(180) NOT NULL,
  "amount" DECIMAL(12,0) NOT NULL,
  "due_date" DATE NOT NULL,
  "status" "InvoiceStatus" NOT NULL DEFAULT 'ISSUED',
  "note" TEXT,
  "issued_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "invoices_student_id_status_idx" ON "invoices" ("student_id", "status");
CREATE INDEX "invoices_status_due_date_idx" ON "invoices" ("status", "due_date");
CREATE INDEX "invoices_plan_id_idx" ON "invoices" ("plan_id");
CREATE INDEX "invoices_issued_by_id_idx" ON "invoices" ("issued_by_id");

ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_plan_id_fkey"
  FOREIGN KEY ("plan_id") REFERENCES "tuition_plans" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_issued_by_id_fkey"
  FOREIGN KEY ("issued_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "payments" (
  "id" UUID NOT NULL,
  "invoice_id" UUID NOT NULL,
  "amount" DECIMAL(12,0) NOT NULL,
  "method" "PaymentMethod" NOT NULL,
  "paid_at" TIMESTAMPTZ(3) NOT NULL,
  "reference" VARCHAR(120),
  "note" TEXT,
  "recorded_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "payments_invoice_id_paid_at_idx" ON "payments" ("invoice_id", "paid_at");
CREATE INDEX "payments_recorded_by_id_idx" ON "payments" ("recorded_by_id");

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_invoice_id_fkey"
  FOREIGN KEY ("invoice_id") REFERENCES "invoices" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_recorded_by_id_fkey"
  FOREIGN KEY ("recorded_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
