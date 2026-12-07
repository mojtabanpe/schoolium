-- Phase 2B: Multi-tenancy for all relational domain tables

DO $$
DECLARE
  default_school_id UUID;
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'school_periods',
    'attendance_sessions',
    'attendance_settings',
    'parent_meeting_requests',
    'assignment_submissions',
    'rubrics',
    'assignment_rubrics',
    'question_banks',
    'exams',
    'class_subjects',
    'weekly_schedule_entries',
    'counselor_availability',
    'counseling_appointments',
    'counseling_threads',
    'behavior_reports',
    'student_risk_scores',
    'tuition_plans',
    'invoices',
    'activities',
    'consent_forms',
    'buffet_menus',
    'buffet_orders',
    'suggestions',
    'student_profiles',
    'enrollment_events',
    'material_hidden_subjects',
    'course_materials'
  ];
BEGIN
  SELECT id INTO default_school_id
  FROM schools
  ORDER BY is_demo DESC, created_at ASC
  LIMIT 1;

  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS school_id UUID', tbl);

    IF default_school_id IS NOT NULL THEN
      EXECUTE format('UPDATE %I SET school_id = $1 WHERE school_id IS NULL', tbl) USING default_school_id;
    END IF;

    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (school_id)', tbl || '_school_id_idx', tbl);

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = tbl || '_school_id_fkey'
    ) THEN
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE ON UPDATE CASCADE',
        tbl,
        tbl || '_school_id_fkey'
      );
    END IF;
  END LOOP;
END $$;

-- Scope per-school unique constraints so School A and School B never collide
DROP INDEX IF EXISTS "school_periods_sort_order_key";
CREATE UNIQUE INDEX IF NOT EXISTS "school_periods_school_id_sort_order_key"
  ON "school_periods"("school_id", "sort_order");

DROP INDEX IF EXISTS "buffet_menus_serve_on_key";
CREATE UNIQUE INDEX IF NOT EXISTS "buffet_menus_school_id_serve_on_key"
  ON "buffet_menus"("school_id", "serve_on");
