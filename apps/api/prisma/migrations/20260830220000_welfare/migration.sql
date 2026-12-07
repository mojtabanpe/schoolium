CREATE TYPE "ActivityKind" AS ENUM ('COMPETITION', 'TRIP', 'CLASS');
CREATE TYPE "EnrollmentStatus" AS ENUM ('ENROLLED', 'WAITLISTED', 'CANCELLED');
CREATE TYPE "ConsentStatus" AS ENUM ('PENDING', 'GRANTED', 'DECLINED');

CREATE TABLE "activities" (
  "id" UUID NOT NULL,
  "kind" "ActivityKind" NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "description" TEXT,
  "location" VARCHAR(200),
  "starts_at" TIMESTAMPTZ(3) NOT NULL,
  "ends_at" TIMESTAMPTZ(3),
  "capacity" INTEGER NOT NULL,
  "fee" DECIMAL(12,0),
  "requires_consent" BOOLEAN NOT NULL DEFAULT false,
  "registration_closes_at" TIMESTAMPTZ(3),
  "is_published" BOOLEAN NOT NULL DEFAULT false,
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "activities_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "activities_is_published_starts_at_idx" ON "activities" ("is_published", "starts_at");
CREATE INDEX "activities_created_by_id_idx" ON "activities" ("created_by_id");

ALTER TABLE "activities"
  ADD CONSTRAINT "activities_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "activity_enrollments" (
  "id" UUID NOT NULL,
  "activity_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "status" "EnrollmentStatus" NOT NULL DEFAULT 'ENROLLED',
  "position" INTEGER NOT NULL,
  "enrolled_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "activity_enrollments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "activity_enrollments_activity_id_student_id_key" ON "activity_enrollments" ("activity_id", "student_id");
-- The queue position is unique per activity: two families cannot hold the same place.
CREATE UNIQUE INDEX "activity_enrollments_activity_id_position_key" ON "activity_enrollments" ("activity_id", "position");
CREATE INDEX "activity_enrollments_student_id_status_idx" ON "activity_enrollments" ("student_id", "status");

ALTER TABLE "activity_enrollments"
  ADD CONSTRAINT "activity_enrollments_activity_id_fkey"
  FOREIGN KEY ("activity_id") REFERENCES "activities" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "activity_enrollments"
  ADD CONSTRAINT "activity_enrollments_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "consent_forms" (
  "id" UUID NOT NULL,
  "activity_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "status" "ConsentStatus" NOT NULL DEFAULT 'PENDING',
  "signed_name" VARCHAR(160),
  "parent_id" UUID,
  "decided_at" TIMESTAMPTZ(3),
  "note" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "consent_forms_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "consent_forms_activity_id_student_id_key" ON "consent_forms" ("activity_id", "student_id");
CREATE INDEX "consent_forms_status_created_at_idx" ON "consent_forms" ("status", "created_at");
CREATE INDEX "consent_forms_parent_id_idx" ON "consent_forms" ("parent_id");

ALTER TABLE "consent_forms"
  ADD CONSTRAINT "consent_forms_activity_id_fkey"
  FOREIGN KEY ("activity_id") REFERENCES "activities" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "consent_forms"
  ADD CONSTRAINT "consent_forms_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "consent_forms"
  ADD CONSTRAINT "consent_forms_parent_id_fkey"
  FOREIGN KEY ("parent_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "buffet_menus" (
  "id" UUID NOT NULL,
  "serve_on" DATE NOT NULL,
  "order_cutoff_at" TIMESTAMPTZ(3) NOT NULL,
  "items" JSONB NOT NULL,
  "is_published" BOOLEAN NOT NULL DEFAULT false,
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "buffet_menus_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "buffet_menus_serve_on_key" ON "buffet_menus" ("serve_on");
CREATE INDEX "buffet_menus_is_published_serve_on_idx" ON "buffet_menus" ("is_published", "serve_on");

ALTER TABLE "buffet_menus"
  ADD CONSTRAINT "buffet_menus_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "buffet_orders" (
  "id" UUID NOT NULL,
  "menu_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "item_id" VARCHAR(40) NOT NULL,
  "item_name" VARCHAR(160) NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "unit_price" DECIMAL(12,0) NOT NULL,
  "ordered_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "buffet_orders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "buffet_orders_menu_id_student_id_item_id_key" ON "buffet_orders" ("menu_id", "student_id", "item_id");
CREATE INDEX "buffet_orders_student_id_created_at_idx" ON "buffet_orders" ("student_id", "created_at");

ALTER TABLE "buffet_orders"
  ADD CONSTRAINT "buffet_orders_menu_id_fkey"
  FOREIGN KEY ("menu_id") REFERENCES "buffet_menus" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "buffet_orders"
  ADD CONSTRAINT "buffet_orders_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
