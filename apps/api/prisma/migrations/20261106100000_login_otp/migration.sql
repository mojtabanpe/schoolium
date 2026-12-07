-- One-time login codes sent by SMS (P13-8). Only a bcrypt hash of the code is kept.
CREATE TABLE IF NOT EXISTS "otp_challenges" (
    "id" UUID NOT NULL,
    "phone" VARCHAR(32) NOT NULL,
    "code_hash" VARCHAR(255) NOT NULL,
    "user_id" UUID,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    "request_ip" VARCHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_challenges_pkey" PRIMARY KEY ("id")
);

-- Every read is "the newest challenges for this number": the latest one to verify
-- against, and the recent ones to count for the cooldown and the hourly cap.
CREATE INDEX IF NOT EXISTS "otp_challenges_phone_created_at_idx" ON "otp_challenges" ("phone", "created_at");
