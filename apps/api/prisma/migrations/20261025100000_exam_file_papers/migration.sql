-- An exam may be set as a PDF with no bank questions, and a student may answer by
-- photographing their answer sheet. The full mark of such a paper cannot be summed
-- from question points, so it is stored on the exam.
ALTER TYPE "AttachmentOwnerType" ADD VALUE 'EXAM_ANSWER';
ALTER TABLE "exams" ADD COLUMN "total_points" DECIMAL(6,2);
