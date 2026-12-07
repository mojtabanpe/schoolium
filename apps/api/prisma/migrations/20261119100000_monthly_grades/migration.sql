-- One mark per student and assessment column in a Persian calendar month.
CREATE UNIQUE INDEX "app_records_monthly_grade_slot_key"
ON "app_records" (
  ("payload"->>'class_id'),
  ("payload"->>'subject_id'),
  ("payload"->>'month'),
  ("payload"->>'student_id'),
  ("payload"->>'assessment_slot')
)
WHERE "source_table" = 'public.monthly_grades';
