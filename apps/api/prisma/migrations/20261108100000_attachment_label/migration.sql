-- P14-1. What a file is within its owner: a course chapter's «درسنامه» or «نمونه سوال».
ALTER TABLE "attachments" ADD COLUMN IF NOT EXISTS "label" VARCHAR(40);
