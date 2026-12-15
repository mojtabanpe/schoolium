import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { SchedulerRegistry } from '@nestjs/schedule';
import { JobRunStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import { JobsService } from './jobs.service';

describe('JobsService', () => {
  let service: JobsService;
  let prisma: {
    school: { findUnique: jest.Mock; findMany: jest.Mock };
    jobRun: {
      create: jest.Mock;
      update: jest.Mock;
      findMany: jest.Mock;
      deleteMany: jest.Mock;
    };
  };
  const cronJobs = new Map<string, { start: jest.Mock; stop: jest.Mock }>();

  beforeEach(async () => {
    cronJobs.clear();
    prisma = {
      school: {
        findUnique: jest.fn().mockResolvedValue({ id: 'school-1' }),
        findMany: jest.fn().mockResolvedValue([{ id: 'school-1' }]),
      },
      jobRun: {
        create: jest.fn().mockResolvedValue({ id: 'r1' }),
        update: jest
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({ id: 'r1', ...data }),
          ),
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 7 }),
      },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JobsService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: SchedulerRegistry,
          useValue: {
            addCronJob: jest.fn((name: string) =>
              cronJobs.set(name, { start: jest.fn(), stop: jest.fn() }),
            ),
            getCronJob: jest.fn((name: string) => cronJobs.get(name)),
          },
        },
        {
          provide: ConfigService,
          useValue: { get: jest.fn(() => 'Asia/Tehran') },
        },
      ],
    }).compile();
    service = module.get(JobsService);
  });

  // `register` builds a real CronJob with real timers; without this the suite leaks
  // handles and only exits under --forceExit.
  afterEach(() => service.onModuleDestroy());

  const register = (handler: () => Promise<string | void>) =>
    service.register({
      name: 'test.job',
      cron: '0 30 7 * * *',
      description: 'test',
      handler,
    });

  it('records a successful run with the handler summary', async () => {
    register(async () => '3 rows');
    await service.run('test.job');
    expect(prisma.jobRun.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: JobRunStatus.SUCCEEDED,
          detail: '3 rows',
        }),
      }),
    );
  });

  it('records a failure instead of letting it escape and kill the scheduler', async () => {
    register(async () => {
      throw new Error('boom');
    });
    await expect(service.run('test.job')).resolves.toBeDefined();
    expect(prisma.jobRun.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: JobRunStatus.FAILED,
          error: 'boom',
        }),
      }),
    );
  });

  it('skips a trigger while the same job is still running', async () => {
    let release = () => undefined as void;
    register(() => new Promise<void>((resolve) => (release = resolve)));
    const first = service.run('test.job');
    await expect(service.run('test.job')).resolves.toEqual({ skipped: true });
    release();
    await first;
    expect(prisma.jobRun.create).toHaveBeenCalledTimes(1);
  });

  it('frees the overlap guard after a failure, so the job is not stuck forever', async () => {
    register(async () => {
      throw new Error('boom');
    });
    await service.run('test.job');
    await service.run('test.job');
    expect(prisma.jobRun.create).toHaveBeenCalledTimes(2);
  });

  it('rejects an unknown job name', async () => {
    await expect(service.run('nope')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses a duplicate registration', () => {
    register(async () => undefined);
    expect(() => register(async () => undefined)).toThrow(/already registered/);
  });

  it('skips a school-scoped run when the school was deleted', async () => {
    prisma.school.findUnique.mockResolvedValueOnce(null);
    service.register({
      name: 'school.job',
      cron: '0 30 7 * * *',
      description: 'per school',
      scope: 'school',
      handler: async () => 'ok',
    });
    const result = await service.run('school.job', undefined, 'gone-school');
    expect(result).toEqual([null]);
    expect(prisma.jobRun.create).not.toHaveBeenCalled();
  });

  it('prunes successful runs sooner than failed ones', async () => {
    const before = Date.now();
    expect(await service.pruneRuns(14, 90)).toBe(14);

    const [succeeded, failed] = prisma.jobRun.deleteMany.mock.calls.map(
      ([arg]) => arg.where,
    );
    expect(succeeded.status).toBe(JobRunStatus.SUCCEEDED);
    expect(failed.status).toBe(JobRunStatus.FAILED);
    // 14 days back vs 90 — and neither cutoff is in the future.
    const days = (cutoff: Date) =>
      Math.round((before - cutoff.getTime()) / 86_400_000);
    expect(days(succeeded.startedAt.lt)).toBe(14);
    expect(days(failed.startedAt.lt)).toBe(90);
    // A run still marked RUNNING is never deleted: it means the process died mid-job.
    expect(prisma.jobRun.deleteMany.mock.calls).toHaveLength(2);
  });
});
