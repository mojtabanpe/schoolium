-- «کادر مدرسه»: staff who are not teachers — deputies and the office.
-- Added after TEACHER so the `role ASC` orderings the pickers use keep staff
-- beside the teachers rather than among the students.
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'STAFF' AFTER 'TEACHER';
