export type UserRole =
  | 'super_admin'
  | 'admin'
  | 'teacher'
  /** Deputies and the office: a teacher's permissions, without a class of their own. */
  | 'staff'
  | 'student'
  | 'parent';
export type TermType = 'term1' | 'term2' | 'term3' | 'final';
export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';

export interface Profile {
  id: string;
  full_name: string;
  username: string | null;
  phone: string | null;
  avatar_url: string | null;
  /** The one class a student sits in; null for staff and unplaced students. */
  class_id: string | null;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  /** A parent's children, from `GET /users/me` — the links themselves are staff-only. */
  children?: { id: string; full_name: string }[];
}

export interface Class {
  id: string;
  name: string;
  grade_level: string | null;
  academic_year: string | null;
  teacher_id: string | null;
}

export interface Subject {
  id: string;
  name: string;
  code: string | null;
}

export interface Grade {
  id: string;
  student_id: string;
  subject_id: string;
  class_id: string;
  term: TermType;
  score: number;
  academic_year: string;
  note: string | null;
}

export interface Attendance {
  id: string;
  student_id: string;
  class_id: string;
  date: string;
  status: AttendanceStatus;
  note: string | null;
}

export interface Assignment {
  id: string;
  class_id: string;
  subject_id: string;
  teacher_id: string | null;
  title: string;
  description: string | null;
  due_date: string | null;
}

export interface Announcement {
  id: string;
  title: string;
  /** short plain-text summary shown on news cards */
  body: string;
  /** full dashboard-authored rich content shown on the public detail page */
  content_html: string | null;
  author_id: string | null;
  target_roles: UserRole[];
  /** optional cover image shown on the public site */
  image_url: string | null;
  image_path: string | null;
  is_published: boolean;
  published_at: string | null;
  created_at: string;
}

export interface Message {
  id: string;
  thread_id: string;
  sender_id: string;
  receiver_id: string | null;
  body: string;
  is_read: boolean;
  created_at: string;
}

export interface Notification {
  id: string;
  user_id: string;
  title: string;
  body: string | null;
  type: string;
  is_read: boolean;
  link: string | null;
  created_at: string;
}

export interface Article {
  id: string;
  title: string;
  summary: string;
  body: string;
  is_published: boolean;
  created_at: string;
  updated_at: string;
}

export interface SiteSetting {
  key: string;
  value: string;
  updated_at: string;
}

export interface NewsletterSubscriber {
  id: string;
  email: string;
  created_at: string;
}

/** هنرستان vs دبیرستان */
export type StudyFieldCategory = 'vocational' | 'high';

export interface StudyField {
  id: string;
  slug: string;
  title: string;
  category: StudyFieldCategory;
  image_url: string | null;
  description: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/** a school facility; `parent_id` makes it a tree of arbitrary depth */
export interface Facility {
  id: string;
  parent_id: string | null;
  slug: string;
  title: string;
  icon_url: string | null;
  icon_path: string | null;
  summary: string;
  /** rich HTML authored in the dashboard — sanitize before rendering */
  content: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/** promo poster shown as a modal when the public site loads */
export interface SitePromo {
  id: string;
  title: string;
  image_url: string;
  image_path: string | null;
  link_url: string | null;
  is_active: boolean;
  starts_at: string | null;
  ends_at: string | null;
  created_at: string;
  updated_at: string;
}

/** a place on the public site an admin can point a slide at */
export interface SiteLinkTarget {
  label: string;
  /** `/#<section id>` for a home-page section, `/<path>` for a standalone page */
  url: string;
}

/**
 * Destinations offered in the dashboard when linking a slide. The `#…` ids must
 * stay in step with the section ids on the home page (`navLinks` in `navbar.ts`).
 */
export const SITE_LINK_TARGETS: SiteLinkTarget[] = [
  { label: 'صفحه اصلی', url: '/' },
  { label: 'درباره ما', url: '/#why' },
  { label: 'مقاطع تحصیلی', url: '/#levels' },
  { label: 'امکانات', url: '/#facilities' },
  { label: 'کادر مدرسه', url: '/#staff' },
  { label: 'اخبار و اطلاعیه‌ها', url: '/#news' },
  { label: 'افتخارات', url: '/#honors' },
  { label: 'مقالات', url: '/#articles' },
  { label: 'تماس با ما', url: '/#contact' },
  { label: 'همه اخبار', url: '/news' },
  { label: 'پیش‌ثبت‌نام', url: '/preregister' },
  { label: 'همکاری با ما', url: '/join-us' },
  { label: 'سؤالات متداول', url: '/faq' },
  { label: 'قوانین و مقررات', url: '/rules' },
];

/** a slide in the horizontal image slider at the top of the public site */
export interface SiteSlide {
  id: string;
  title: string;
  subtitle: string;
  image_url: string;
  image_path: string | null;
  /**
   * where the slide points. Either an in-site destination (`/#news`, `/preregister`)
   * or an absolute URL — the site opens the latter in a new tab.
   */
  link_url: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/** an award or achievement shown in the افتخارات carousel on the public site */
export interface SiteHonor {
  id: string;
  title: string;
  description: string;
  image_url: string;
  image_path: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/**
 * P9-1. One calendar occasion on the public site's «مناسبت‌های پیش‌رو» rail.
 *
 * `date` is a Gregorian `YYYY-MM-DD` day, as everywhere else in this codebase — the
 * Jalaali calendar is a presentation of it. The site groups several occasions falling
 * on the same day into one card, so two rows may share a date.
 *
 * Rows are removed automatically once they are `OCCASION_RETENTION_DAYS` past (the
 * `site.occasion-cleanup` job in the API), which is why there is no `is_active` flag:
 * an occasion is over or it is not, and that is what the date says.
 */
export interface SiteOccasion {
  id: string;
  date: string;
  /**
   * The first title, kept for rows written before P9-12 and for anything that reads
   * one title. New rows write it *and* `titles`, with `title === titles[0]`.
   */
  title: string;
  /**
   * P9-12. One day often carries several occasions («روز معلم» and a رحلت on the same
   * date), and the site's card stacks them. Read this and fall back to `[title]` —
   * never the other way round.
   */
  titles?: string[];
  is_holiday: boolean;
  created_at: string;
  updated_at?: string;
}

/** a member of the school staff shown in the کادر مدرسه section of the public site */
export interface SiteStaff {
  id: string;
  full_name: string;
  /** job title, e.g. «معاون آموزشی» */
  role_title: string;
  /** degrees and certificates, one per line */
  credentials: string;
  photo_url: string;
  photo_path: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/** review state for a public form submission */
export type SubmissionStatus = 'new' | 'reviewed' | 'accepted' | 'rejected';

/** فرم ثبت‌نام متقاضیان همکاری — submitted from the public site */
export interface TeacherApplication {
  id: string;
  full_name: string;
  father_name: string;
  national_id: string;
  birth_date: string;
  gender: string;
  marital_status: string;
  phone: string;
  emergency_phone: string;
  city: string;
  address: string;
  degree: string;
  field_of_study: string;
  specialization: string;
  university: string;
  graduation_year: string;
  gpa: string;
  desired_role: string;
  desired_role_other: string;
  teachable_subjects: string;
  teachable_grades: string;
  has_experience: boolean;
  years_experience: string;
  last_workplace: string;
  previous_levels: string;
  courses: string;
  extra_skills: string;
  successful_teacher_traits: string;
  motivation_method: string;
  why_gam: string;
  status: SubmissionStatus;
  admin_note: string;
  created_at: string;
}

/** فرم پیش‌ثبت‌نام دانش‌آموزان — submitted from the public site */
export interface StudentPreregistration {
  id: string;
  student_name: string;
  national_id: string;
  birth_date: string;
  requested_level: string;
  requested_grade: string;
  current_school: string;
  current_grade: string;
  last_year_gpa: string;
  special_school: boolean;
  special_school_note: string;
  father_name: string;
  father_phone: string;
  father_job: string;
  father_education: string;
  mother_name: string;
  mother_phone: string;
  mother_job: string;
  mother_education: string;
  primary_phone: string;
  emergency_phone: string;
  address: string;
  interests: string[];
  interests_other: string;
  needs_support: boolean;
  support_note: string;
  expectations: string[];
  expectations_other: string;
  positive_traits: string;
  areas_to_improve: string;
  goal_from_gam: string;
  heard_from: string;
  heard_from_other: string;
  has_visited: boolean;
  study_field: string;
  vocational_field: string;
  field_confidence: string;
  university_field: string;
  dream_job: string;
  needs_counseling: boolean;
  field_reasons: string[];
  field_reason_other: string;
  career_knowledge: string;
  future_notes: string;
  status: SubmissionStatus;
  admin_note: string;
  created_at: string;
}

/**
 * What a participant is allowed to do inside a meeting. RoomKit only knows
 * `canPublish`, so everything finer than "may I turn my camera on" is decided
 * here when the token is minted and carried in the join grant.
 */
export type MeetingRole = 'host' | 'presenter' | 'attendee' | 'guest';

/** Who may write in the class chat. Enforced by the room app, not by RoomKit. */
export type MeetingChatMode = 'everyone' | 'teacher_only' | 'disabled';

/**
 * Who a meeting is for. `classes` (the default, and every meeting written before the
 * field existed) is a class session — or a webinar when no class is picked. `staff`
 * is the principal meeting some of the teachers (`staff_ids`): no class, no attendance;
 * the invited teachers join with their own account, everyone else is turned away.
 * `parents` is a parents' meeting (اولیا و مربیان): the parents of `class_ids` and any
 * teacher may come in, students may not; no subject, bell or attendance.
 */
export type MeetingAudience = 'classes' | 'staff' | 'parents';

/**
 * A private RoomKit meeting. `passcode` only ever comes back to the dashboard —
 * the public `room` app proves it knows the passcode through `POST /meetings/join`
 * and never reads the row.
 *
 * A meeting with a `class_id` is a *class session*: the roster is the students
 * whose `class_id` matches, students join with their own account instead of a passcode,
 * and their time in the room turns into an attendance record.
 */
export interface Meeting {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  passcode: string;
  max_participants: number;
  host_name: string | null;
  scheduled_at: string | null;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  /** null for a plain webinar; set for a class session — the first of `class_ids`. */
  class_id: string | null;
  /**
   * Every class the session is held for: a merged lesson, or the principal meeting
   * several classes. Absent on meetings written before it existed — read `class_id`.
   */
  class_ids?: string[];
  subject_id: string | null;
  teacher_id: string | null;
  /** the school bell this class session belongs to — needed to roll presence into attendance. */
  period_id: string | null;
  starts_at: string | null;
  ends_at: string | null;
  /** absent on meetings written before weekly recurrence — read as `false`. */
  weekly?: boolean;
  /** minutes before `starts_at` that students may already be in the room. */
  early_join_minutes: number;
  /** students get `canPublish` on their token — off by default (سند: میکروفن دانش‌آموزان خاموش). */
  student_can_publish: boolean;
  /** a webinar still accepts name + passcode from anyone. */
  allow_guests: boolean;
  chat_mode: MeetingChatMode;
  /** absent on meetings written before it existed — read as `classes`. */
  audience?: MeetingAudience;
  /** the teachers a staff meeting was called with */
  staff_ids?: string[];
  /** identities the host removed; refused a new token for this meeting. */
  banned_identities: string[];
  /**
   * Identities the teacher opened the mic for, one by one. Outranks
   * `student_can_publish`. Applied to the live connection through RoomKit, and
   * written into every later token so a rejoin keeps it.
   */
  speaker_identities: string[];
  /** Identities the teacher let show their camera — the same as above, for video. */
  camera_identities?: string[];
}

/**
 * One stay of one participant in one meeting. Written by the room app on join
 * and on leave; `left_at` stays null when a tab dies, so readers must treat an
 * old open row as ended (see `MEETING_SESSION_STALE_MS`).
 */
export interface MeetingSession {
  id: string;
  meeting_id: string;
  meeting_slug: string;
  user_id: string | null;
  identity: string;
  display_name: string;
  role: MeetingRole;
  joined_at: string;
  left_at: string | null;
  created_at: string;
}

/** One attending student in a read-only post-class report. */
export interface MeetingReportStudent {
  studentId: string;
  fullName: string;
  minutes: number;
  firstJoinedAt: string;
  lastLeftAt: string;
  sessionsCount: number;
}

/**
 * Read-only post-class summary. A session is ended only when the teacher leaves
 * it (`endedAt` is the teacher's leave time, never `ends_at` or an automatic timeout).
 */
export interface MeetingAttendanceReport {
  meetingId: string;
  slug: string;
  title: string;
  className: string | null;
  subjectName: string | null;
  teacherId: string | null;
  teacherName: string | null;
  ended: boolean;
  startedAt: string | null;
  endedAt: string | null;
  durationMinutes: number | null;
  students: MeetingReportStudent[];
}

/**
 * A recorded class. RoomKit holds the file and hands out expiring playback
 * links, so `playback_url` goes stale — refresh it from
 * `POST /meetings/:slug/recordings` rather than trusting a stored copy.
 */
export interface MeetingRecording {
  id: string;
  meeting_id: string | null;
  meeting_slug: string;
  class_id: string | null;
  subject_id: string | null;
  title: string;
  /** RoomKit's recording id — the stable handle. */
  recording_id: string;
  status: 'starting' | 'active' | 'complete' | 'failed';
  duration_seconds: number | null;
  size_bytes: number | null;
  playback_url: string | null;
  /** After this, students no longer get a link (سند: تاریخ انقضای لینک). */
  expires_at: string | null;
  allow_download: boolean;
  recorded_at: string;
  created_at: string;
}

/**
 * One line of a class chat, kept after the meeting ends. `deleted_at` is a soft
 * delete: the class stops seeing the line, the school's transcript still knows
 * it was said.
 */
export interface MeetingMessage {
  id: string;
  meeting_id: string;
  meeting_slug: string;
  session_id: string;
  user_id: string | null;
  identity: string;
  display_name: string;
  body: string;
  created_at: string;
  deleted_at: string | null;
  deleted_by?: string | null;
}

/**
 * Class material attached to a meeting. Survives the meeting: the row keeps
 * `class_id` so the file stays reachable from the lesson's archive.
 */
export interface MeetingFile {
  id: string;
  meeting_id: string;
  meeting_slug: string;
  class_id: string | null;
  subject_id: string | null;
  /** the uploader's filename, kept only as a label — the stored path is ours */
  name: string;
  path: string;
  mime: string;
  size: number;
  allow_download: boolean;
  uploaded_by: string;
  uploader_name: string;
  created_at: string;
}

/** What `POST /meetings/join` hands back to the room app. */
export type MeetingPublishSource = 'microphone' | 'camera';

export interface MeetingJoinGrant {
  token: string;
  serverUrl: string;
  identity: string;
  title: string;
  meetingId: string;
  role: MeetingRole;
  canPublish: boolean;
  /**
   * What the teacher has allowed, as the API stores it: `null` for everything.
   * The room trusts this over the media server's own report, which an older
   * RoomKit widens to every source.
   */
  sources?: MeetingPublishSource[] | null;
  chatMode: MeetingChatMode;
  displayName: string;
  /** True when school staff or an admin joins a teacher's class to observe (camera/mic stay off and stage stays full-size). */
  observer?: boolean;
  sessionId: string | null;
  startsAt: string | null;
  endsAt: string | null;
  /**
   * Whether the caller can take attendance as the teacher hosting a class lesson.
   * Absent from an older API: the room then offers it to a teacher host as before.
   */
  attendance?: boolean;
}

export interface RoomkitUsage {
  planMode: 'unlimited' | 'pay_as_you_go' | 'prepaid';
  includedUnits: number;
  usedUnits: number;
  creditLimitUnits: number;
  remainingUnits: number | null;
}

/* ── Vendor billing ─────────────────────────────────────────────────────────
   What the school owes for building and running the platform — distinct from the
   school's own money in `/finance`. Editing needs the write passphrase. */

export type BillingItemKind = 'SETUP' | 'SUPPORT' | 'EXTRA';
export type BillingItemStatus = 'PENDING' | 'PAID' | 'CANCELLED';
/** `read` sees the figures, `write` may also edit them — two separate passphrases. */
export type BillingScope = 'read' | 'write';

export interface BillingItem {
  id: string;
  title: string;
  description: string | null;
  kind: BillingItemKind;
  /** Toman. */
  amount: number;
  dueDate: string | null;
  status: BillingItemStatus;
  /** Payments booked against this line — may be less than `amount`. */
  paid: number;
}

export interface BillingPayment {
  id: string;
  itemId: string | null;
  itemTitle: string | null;
  amount: number;
  paidAt: string;
  method: string | null;
  reference: string | null;
  note: string | null;
}

export interface BillingSubscription {
  title: string;
  amount: number;
  periodMonths: number;
  nextDueDate: string | null;
  note: string | null;
  isActive: boolean;
}

/** Response of `GET /billing/overview`. */
export interface BillingOverview {
  items: BillingItem[];
  payments: BillingPayment[];
  subscription: BillingSubscription | null;
  summary: { total: number; paid: number; balance: number; overdueCount: number };
}

/** Body of `POST`/`PUT /billing/items`. */
export interface BillingItemInput {
  title: string;
  description: string | null;
  kind: BillingItemKind;
  amount: number;
  dueDate: string | null;
  status: BillingItemStatus;
  sortOrder: number;
}

/** Body of `POST`/`PUT /billing/payments`. */
export interface BillingPaymentInput {
  itemId: string | null;
  amount: number;
  paidAt: string;
  method: string | null;
  reference: string | null;
  note: string | null;
}
