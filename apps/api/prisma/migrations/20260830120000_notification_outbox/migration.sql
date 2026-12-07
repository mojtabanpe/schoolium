CREATE TYPE "NotificationChannel" AS ENUM ('IN_APP', 'SMS');
CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

CREATE TABLE "notification_deliveries" (
  "id" UUID NOT NULL,
  "notification_id" UUID NOT NULL,
  "channel" "NotificationChannel" NOT NULL,
  "status" "NotificationDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "destination" VARCHAR(180),
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "last_error" TEXT,
  "sent_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "notification_deliveries_notification_id_channel_key"
  ON "notification_deliveries" ("notification_id", "channel");
CREATE INDEX "notification_deliveries_status_channel_created_at_idx"
  ON "notification_deliveries" ("status", "channel", "created_at");

ALTER TABLE "notification_deliveries"
  ADD CONSTRAINT "notification_deliveries_notification_id_fkey"
  FOREIGN KEY ("notification_id") REFERENCES "dashboard_notifications" ("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing rows predate the outbox. They were all delivered in-app the moment they
-- were written, so record that rather than leaving their delivery history empty.
INSERT INTO "notification_deliveries" (
  "id", "notification_id", "channel", "status", "sent_at", "created_at", "updated_at"
)
SELECT gen_random_uuid(), "id", 'IN_APP', 'SENT', "created_at", "created_at", "created_at"
FROM "dashboard_notifications";
