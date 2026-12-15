import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { JobRunStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import { runWithSchoolId } from '../tenant/tenant-context';

/** Return a short human-readable summary; it is stored on the run for staff to read. */
export type JobHandler = (schoolId?: string) => Promise<string | void>;

/**
 * - `'platform'`: runs once globally with `JobRun.schoolId = null` (e.g. OTP / JobRun pruning).
 * - `'school'`: iterates over every school, runs the handler inside `runWithSchoolId(school.id)`,
 *   and records one `JobRun` per school with `JobRun.schoolId = school.id`.
 */
export type JobScope = 'platform' | 'school';

export interface JobDefinition {
  name: string;
  /** Standard 6-field cron, interpreted in `SCHOOL_TIMEZONE`. */
  cron: string;
  description: string;
  scope?: JobScope;
  handler: JobHandler;
}

@Injectable()
export class JobsService implements OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private readonly definitions = new Map<string, JobDefinition>();
  /** Kept so shutdown can stop timers directly instead of via the registry. */
  private readonly cronJobs = new Map<string, CronJob>();
  /**
   * Overlap guard. The API runs as a single process (see `compose.production.yaml`),
   * so an in-memory set is enough; if it is ever scaled out this must become a
   * database lock, or a slow job will run twice concurrently.
   */
  private readonly running = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduler: SchedulerRegistry,
    private readonly config: ConfigService,
  ) {}

  /** Feature modules register their own jobs on init, so each owns its schedule. */
  register(definition: JobDefinition) {
    if (this.definitions.has(definition.name)) {
      throw new Error(`Job "${definition.name}" is already registered`);
    }
    this.definitions.set(definition.name, definition);
    const job = new CronJob(
      definition.cron,
      () => void this.run(definition.name),
      null,
      false,
      this.config.get<string>('SCHOOL_TIMEZONE', 'Asia/Tehran'),
    );
    this.cronJobs.set(definition.name, job);
    this.scheduler.addCronJob(definition.name, job);
    job.start();
    this.logger.log(`Registered job "${definition.name}" (${definition.cron})`);
  }

  /**
   * Move a registered job to a new schedule. Used when the cron is derived from a
   * setting staff can change — re-registering under the same name would throw, and
   * leaving the old timer running would fire at the old time forever.
   */
  reschedule(name: string, cron: string) {
    const definition = this.definitions.get(name);
    const existing = this.cronJobs.get(name);
    if (!definition || !existing)
      throw new NotFoundException(`کار زمان‌بندی‌شده «${name}» تعریف نشده است`);
    if (definition.cron === cron) return;
    void existing.stop();
    this.scheduler.deleteCronJob(name);
    this.cronJobs.delete(name);
    this.definitions.delete(name);
    this.register({ ...definition, cron });
  }

  list() {
    return [...this.definitions.values()].map(
      ({ name, cron, description, scope }) => ({
        name,
        cron,
        description,
        scope: scope ?? 'platform',
        running: this.running.has(name),
      }),
    );
  }

  /**
   * Execute a job and record the attempt. A throwing handler is caught and stored
   * rather than rethrown: one failing job must not take down the scheduler, and the
   * failure is visible in the run history either way.
   *
   * For `scope: 'school'` jobs, iterates over all schools (or the single `schoolId`
   * passed in), executing each inside `runWithSchoolId(schoolId)` and recording an
   * independent `JobRun` with `schoolId` set so one failing school never aborts others.
   */
  async run(name: string, triggeredBy?: string, schoolId?: string) {
    const definition = this.definitions.get(name);
    if (!definition)
      throw new NotFoundException(`کار زمان‌بندی‌شده «${name}» تعریف نشده است`);
    if (this.running.has(name)) {
      this.logger.warn(
        `Job "${name}" is already running; skipping this trigger`,
      );
      return { skipped: true as const };
    }

    this.running.add(name);
    try {
      if (definition.scope === 'school') {
        const schoolIds = schoolId
          ? [schoolId]
          : (
              await this.prisma.school.findMany({
                orderBy: { createdAt: 'asc' },
                select: { id: true },
              })
            ).map((school) => school.id);
        const results = [];
        for (const sid of schoolIds) {
          results.push(await this.runOnce(definition, triggeredBy, sid));
        }
        return results;
      }
      return await this.runOnce(definition, triggeredBy, schoolId);
    } finally {
      this.running.delete(name);
    }
  }

  private async runOnce(
    definition: JobDefinition,
    triggeredBy?: string,
    schoolId?: string,
  ) {
    if (schoolId) {
      const school = await this.prisma.school.findUnique({
        where: { id: schoolId },
        select: { id: true },
      });
      if (!school) {
        this.logger.warn(
          `Skipping job "${definition.name}" — school ${schoolId} no longer exists`,
        );
        return null;
      }
    }

    const run = await this.prisma.jobRun.create({
      data: {
        name: definition.name,
        schoolId: schoolId ?? null,
        triggeredBy: triggeredBy ?? null,
      },
    });
    try {
      const detail = schoolId
        ? await runWithSchoolId(schoolId, () => definition.handler(schoolId))
        : await definition.handler();
      return await this.prisma.jobRun.update({
        where: { id: run.id },
        data: {
          status: JobRunStatus.SUCCEEDED,
          detail: detail || null,
          finishedAt: new Date(),
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Job "${definition.name}"${schoolId ? ` (school ${schoolId})` : ''} failed: ${message}`,
      );
      return await this.prisma.jobRun.update({
        where: { id: run.id },
        data: {
          status: JobRunStatus.FAILED,
          error: message,
          finishedAt: new Date(),
        },
      });
    }
  }

  /**
   * Drop old run rows. Every registered job writes one per fire, and
   * `notifications.sms-delivery` fires once a minute whether or not there is anything
   * to send — on 2026-11-06 production held 47,748 of its rows, all saying the gateway
   * is not configured, and nothing had ever removed one.
   *
   * A failed run is kept far longer than a successful one: the success rows are noise
   * once the next one has succeeded, while a failure is the only record of what went
   * wrong. A run still marked `RUNNING` is kept too — it means the process died
   * mid-job, which is worth seeing.
   */
  async pruneRuns(succeededDays = 14, failedDays = 90) {
    const cutoff = (days: number) =>
      new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const [succeeded, failed] = await Promise.all([
      this.prisma.jobRun.deleteMany({
        where: {
          status: JobRunStatus.SUCCEEDED,
          startedAt: { lt: cutoff(succeededDays) },
        },
      }),
      this.prisma.jobRun.deleteMany({
        where: {
          status: JobRunStatus.FAILED,
          startedAt: { lt: cutoff(failedDays) },
        },
      }),
    ]);
    return succeeded.count + failed.count;
  }

  runs(name?: string, schoolId?: string) {
    return this.prisma.jobRun.findMany({
      where: {
        ...(name ? { name } : {}),
        ...(schoolId ? { schoolId } : {}),
      },
      orderBy: { startedAt: 'desc' },
      take: 100,
    });
  }

  onModuleDestroy() {
    for (const job of this.cronJobs.values()) void job.stop();
    this.cronJobs.clear();
  }
}
