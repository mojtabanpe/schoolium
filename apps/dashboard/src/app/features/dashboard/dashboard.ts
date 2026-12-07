import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';
import { AcademicsApi, type Upcoming } from '../academics/academics-api';
import { PersianCountPipe } from '@schoolium/numerals-ui';
import { JalaliDatePipe } from '@schoolium/date-input';
import type { MeetingAttendanceReport } from '@schoolium/models';
import { RoomkitService } from '../../core/services/roomkit.service';

/** One live or upcoming online class, from `GET /meetings/mine`. */
interface OnlineClass {
  id: string;
  slug: string;
  title: string;
  className: string | null;
  subjectName: string | null;
  /** `staff`: the principal meeting some teachers; `parents`: اولیا و مربیان */
  audience?: 'classes' | 'staff' | 'parents';
  startsAt: string;
  endsAt: string | null;
  live: boolean;
  /** from the early-join window; a teacher opens their own lesson any time */
  canJoin: boolean;
}

interface StatCard {
  label: string;
  count: number;
  icon: string;
  color: string;
  link: string;
}

interface QuickAction {
  label: string;
  icon: string;
  link: string;
  permission?: string;
}

const HONORIFICS = new Set(['جناب', 'آقای', 'آقا', 'خانم', 'سرکار', 'دکتر', 'استاد', 'مهندس']);

@Component({
  selector: 'gam-dashboard',
  imports: [RouterLink, PersianCountPipe, JalaliDatePipe],
  templateUrl: './dashboard.html',
})
export class Dashboard implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly database = inject(DatabaseService);
  private readonly roomkit = inject(RoomkitService);
  private readonly academics = inject(AcademicsApi);
  private readonly destroyRef = inject(DestroyRef);

  /** Live and upcoming online classes and meetings, for teachers, school staff, students and parents. */
  protected readonly onlineClasses = signal<OnlineClass[] | null>(null);
  protected readonly onlineSearch = signal('');
  protected readonly filteredOnlineClasses = computed(() => {
    const list = this.onlineClasses() ?? [];
    const query = this.onlineSearch().trim().toLowerCase();
    if (!query) return list;
    return list.filter((item) =>
      [item.title, item.className ?? '', item.subjectName ?? '', item.slug]
        .join(' ')
        .toLowerCase()
        .includes(query),
    );
  });
  protected readonly showsOnlineClasses = computed(() =>
    this.auth.isTeacher() || this.auth.isStaff() || this.auth.role() === 'student' || this.auth.role() === 'parent');
  protected readonly showsClassReports = computed(() =>
    this.auth.isTeacher() || this.auth.isStaff());
  protected readonly classReports = signal<MeetingAttendanceReport[] | null>(null);
  protected readonly activeReport = signal<MeetingAttendanceReport | null>(null);
  protected readonly onlineTitle = computed(() =>
    this.auth.isTeacher() || this.auth.isStaff() ? 'کلاس‌ها و جلسه‌های آنلاین' : this.auth.role() === 'parent' ? 'جلسه‌های آنلاین اولیا' : 'کلاس‌های آنلاین');

  protected roomUrl(slug: string): string {
    return this.roomkit.inviteUrl(slug);
  }

  private async loadOnlineClasses() {
    const { data, error } = await this.database.client.request<OnlineClass[]>('/meetings/mine');
    this.onlineClasses.set(error ? null : (data ?? []));
  }

  private async loadClassReports() {
    try {
      this.classReports.set(await this.roomkit.reports());
    } catch {
      this.classReports.set([]);
    }
  }

  /** P2-14 — what is due next, for whoever is looking. */
  protected readonly upcoming = signal<Upcoming | null>(null);

  protected readonly statsLoading = signal(true);
  protected readonly stats = signal<StatCard[]>([
    { label: 'دانش‌آموزان', count: 0, icon: '👨‍🎓', color: 'border-blue-500', link: '/students' },
    { label: 'معلمان', count: 0, icon: '👨‍🏫', color: 'border-green-500', link: '/teachers' },
    { label: 'کلاس‌ها', count: 0, icon: '🏫', color: 'border-purple-500', link: '/classes' },
    { label: 'تکالیف فعال', count: 0, icon: '📝', color: 'border-orange-500', link: '/assignments' },
  ]);

  /** «جناب آقای ناصر فتحی» → «ن»: the title is not the person. */
  protected readonly initial = computed(() => {
    const words = (this.auth._profile()?.full_name ?? '').trim().split(/\s+/);
    const name = words.find((word) => !HONORIFICS.has(word)) ?? words[0] ?? '';
    return name.charAt(0) || '؟';
  });

  protected readonly greeting = computed(() => {
    const name = this.auth._profile()?.full_name ?? '';
    const hour = new Date().getHours();
    let time = 'شب بخیر';
    if (hour >= 5 && hour < 12) time = 'صبح بخیر';
    else if (hour >= 12 && hour < 17) time = 'ظهر بخیر';
    else if (hour >= 17 && hour < 21) time = 'عصر بخیر';
    return `${time}، ${name}`;
  });

  /** The line under the greeting — a student is not being welcomed to a management system. */
  protected readonly welcome = computed(() => {
    switch (this.auth.role()) {
      case 'super_admin':
      case 'admin':
        return 'به پنل مدیریت مدرسه نمونه اسکولیوم خوش آمدید';
      case 'teacher':
        return 'به پنل معلمان مدرسه نمونه اسکولیوم خوش آمدید';
      case 'student':
        return 'به پنل دانش‌آموزی مدرسه نمونه اسکولیوم خوش آمدید';
      case 'parent':
        return 'به پنل اولیای مدرسه نمونه اسکولیوم خوش آمدید';
      default:
        return 'به سامانهٔ مدرسه نمونه اسکولیوم خوش آمدید';
    }
  });

  protected readonly quickActions = computed((): QuickAction[] => {
    const role = this.auth.role();
    const base: QuickAction[] = [
      { label: 'نمرات', icon: '📊', link: '/grades' },
      { label: 'حضور و غیاب', icon: '📋', link: '/attendance' },
      { label: 'تکالیف', icon: '📝', link: '/assignments' },
      { label: 'اعلانات', icon: '📢', link: '/announcements' },
      { label: 'پیام‌ها', icon: '💬', link: '/messages' },
    ];
    // A student's shortcuts are the four screens they open every day. Announcements
    // and messages sit in the sidebar and were asked to make room for the lesson
    // repository and the exams list.
    if (role === 'student') {
      return [
        { label: 'نمرات', icon: '📊', link: '/grades' },
        { label: 'حضور و غیاب', icon: '📋', link: '/attendance' },
        { label: 'تکالیف', icon: '📝', link: '/assignments' },
        { label: 'مخزن درسی', icon: '📂', link: '/materials' },
        { label: 'آزمون‌ها', icon: '🧪', link: '/exams' },
      ];
    }
    /**
     * P13-3. A teacher's day is marking and the repository, not the noticeboard:
     * «اعلانات» makes room for «آزمون‌ها» and «مخزن درسی», as it did for a student
     * in P12-4. Messages stay — a teacher is written to.
     */
    if (role === 'teacher') {
      return [
        { label: 'نمرات', icon: '📊', link: '/grades' },
        { label: 'حضور و غیاب', icon: '📋', link: '/attendance' },
        { label: 'تکالیف', icon: '📝', link: '/assignments' },
        { label: 'آزمون‌ها', icon: '🧪', link: '/exams' },
        { label: 'مخزن درسی', icon: '📂', link: '/materials' },
        { label: 'پیام‌ها', icon: '💬', link: '/messages' },
      ];
    }
    if (role === 'super_admin' || role === 'admin') {
      return [
        { label: 'دانش‌آموزان', icon: '👨‍🎓', link: '/students' },
        { label: 'معلمان', icon: '👨‍🏫', link: '/teachers' },
        { label: 'کلاس‌ها', icon: '🏫', link: '/classes' },
        ...base,
        { label: 'گزارش‌ها', icon: '📈', link: '/reports' },
      ];
    }
    return base;
  });

  async ngOnInit() {
    if (this.auth.isSuperAdmin() || this.auth.isAdmin()) {
      await this.loadStats();
    }
    if (this.showsOnlineClasses()) {
      await this.loadOnlineClasses();
      // A class that opens while the page sits open should get its join button.
      const timer = setInterval(() => this.loadOnlineClasses(), 60_000);
      this.destroyRef.onDestroy(() => clearInterval(timer));
    }
    if (this.showsClassReports()) {
      await this.loadClassReports();
    }
    try {
      this.upcoming.set(await this.academics.upcoming());
    } catch {
      // The panel is a convenience; a failure here must not blank the dashboard.
      this.upcoming.set(null);
    }
  }

  private async loadStats() {
    this.statsLoading.set(true);
    const client = this.database.client;
    const [students, teachers, classes, assignments] = await Promise.all([
      client.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'student'),
      client.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'teacher'),
      client.from('classes').select('id', { count: 'exact', head: true }),
      client.from('assignments').select('id', { count: 'exact', head: true }),
    ]);
    this.stats.set([
      { label: 'دانش‌آموزان', count: students.count ?? 0, icon: '👨‍🎓', color: 'border-blue-500', link: '/students' },
      { label: 'معلمان', count: teachers.count ?? 0, icon: '👨‍🏫', color: 'border-green-500', link: '/teachers' },
      { label: 'کلاس‌ها', count: classes.count ?? 0, icon: '🏫', color: 'border-purple-500', link: '/classes' },
      { label: 'تکالیف فعال', count: assignments.count ?? 0, icon: '📝', color: 'border-orange-500', link: '/assignments' },
    ]);
    this.statsLoading.set(false);
  }
}
