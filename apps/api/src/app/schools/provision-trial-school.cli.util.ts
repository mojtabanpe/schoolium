import { closeSync, constants, openSync, unlinkSync } from 'node:fs';

export class ProvisionCliError extends Error {
  constructor(
    message: string,
    readonly code: 'PASSWORD_FILE' | 'INVALID_TRIAL_END',
  ) {
    super(message);
    this.name = 'ProvisionCliError';
  }
}

/** Ensures the path is writable and the file does not exist yet (POSIX O_EXCL). */
export function assertNewPasswordFile(path: string): void {
  try {
    const fd = openSync(
      path,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
      0o600,
    );
    closeSync(fd);
    unlinkSync(path);
  } catch {
    throw new ProvisionCliError(
      'فایل رمز از قبل وجود دارد یا مسیر قابل نوشتن نیست؛ رمز قبل از ذخیره در دیتابیس بررسی می‌شود.',
      'PASSWORD_FILE',
    );
  }
}

/** Returns `undefined` when omitted; rejects dates before today (UTC). */
export function parseTrialEndArg(
  raw: string | undefined,
  now: Date = new Date(),
): Date | undefined {
  if (raw === undefined) return undefined;
  const d = new Date(`${raw.trim()}T23:59:59.999Z`);
  if (Number.isNaN(d.getTime())) {
    throw new ProvisionCliError(
      'تاریخ پایان دوره باید به صورت YYYY-MM-DD باشد.',
      'INVALID_TRIAL_END',
    );
  }
  const todayStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  if (d.getTime() < todayStart.getTime()) {
    throw new ProvisionCliError(
      'تاریخ پایان دوره آزمایشی نمی‌تواند در گذشته باشد.',
      'INVALID_TRIAL_END',
    );
  }
  return d;
}
