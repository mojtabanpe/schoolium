-- CreateTable
CREATE TABLE "SchoolSite" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "subdomain" TEXT NOT NULL,
    "template" TEXT NOT NULL DEFAULT 'default',
    "brandColor" TEXT NOT NULL DEFAULT '#1f6b3a',
    "logoUrl" TEXT,
    "tagline" TEXT,
    "about" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SchoolSite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SchoolNews" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SchoolNews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SchoolSite_schoolId_key" ON "SchoolSite"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "SchoolSite_subdomain_key" ON "SchoolSite"("subdomain");

-- CreateIndex
CREATE INDEX "SchoolNews_schoolId_createdAt_idx" ON "SchoolNews"("schoolId", "createdAt");

-- AddForeignKey
ALTER TABLE "SchoolSite" ADD CONSTRAINT "SchoolSite_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolNews" ADD CONSTRAINT "SchoolNews_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Subdomain label: 3-30 chars, lowercase letters/digits/hyphen, no leading/trailing hyphen.
-- (The reserved-name list lives in the API; this keeps raw SQL writes sane too.)
ALTER TABLE "SchoolSite" ADD CONSTRAINT "SchoolSite_subdomain_format_check" CHECK ("subdomain" ~ '^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$');
