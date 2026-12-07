import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { AuthService } from '../../core/services/auth';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import {
  ReportsApi,
  type Comparison,
  type RiskRow,
  type SubjectDifficulty,
  type TeacherPerformance,
} from './reports-api';
import { PersianCountPipe, PersianNumberPipe, PersianPercentPipe } from '@schoolium/numerals-ui';

@Component({
  selector: 'gam-reports',
  imports: [SkeletonRows, PersianCountPipe, PersianNumberPipe, PersianPercentPipe],
  templateUrl: './reports.html',
})
export class Reports implements OnInit {
  private readonly api = inject(ReportsApi);
  protected readonly auth = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly success = signal<string | null>(null);

  protected readonly difficulty = signal<SubjectDifficulty | null>(null);
  protected readonly comparison = signal<Comparison | null>(null);
  protected readonly teachers = signal<TeacherPerformance[]>([]);
  protected readonly risk = signal<RiskRow[]>([]);
  protected readonly section = signal<'difficulty' | 'comparison' | 'teachers' | 'risk'>('difficulty');

  protected readonly canSeeTeachers = computed(
    () => this.auth.isSuperAdmin() || this.auth.isAdmin(),
  );

  async ngOnInit() {
    try {
      const [difficulty, comparison] = await Promise.all([
        this.api.subjectDifficulty(),
        this.api.comparison(),
      ]);
      this.difficulty.set(difficulty);
      this.comparison.set(comparison);
      // The risk list and the teacher tables are management-only on the API side;
      // asking for them as a teacher is a 403 that would blank the whole screen.
      if (this.canSeeTeachers()) {
        this.teachers.set(await this.api.teachers());
        this.risk.set(await this.api.risk());
      }
    } catch (error) {
      this.fail(error);
    } finally {
      this.loading.set(false);
    }
  }

  protected show(section: 'difficulty' | 'comparison' | 'teachers' | 'risk') {
    this.section.set(section);
    this.clearMessages();
  }

  protected async recompute() {
    this.saving.set(true);
    this.clearMessages();
    try {
      const result = await this.api.recomputeRisk();
      this.risk.set(await this.api.risk());
      this.success.set(`${result.scored} دانش‌آموز بررسی شد؛ ${result.high} پرخطر، ${result.alerted} هشدار تازه.`);
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected bandLabel(band: RiskRow['band']) {
    return { LOW: 'کم‌خطر', MEDIUM: 'نیازمند توجه', HIGH: 'پرخطر' }[band];
  }
  protected bandClass(band: RiskRow['band']) {
    return {
      LOW: 'text-green-600',
      MEDIUM: 'text-amber-600',
      HIGH: 'text-red-600',
    }[band];
  }

  private clearMessages() {
    this.error.set(null);
    this.success.set(null);
  }
  private fail(error: unknown) {
    this.error.set(error instanceof Error ? error.message : 'خطا');
  }
}
