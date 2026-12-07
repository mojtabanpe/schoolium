/** Job name and periodic tick schedule for per-school morning attendance roll-up. */
export const MORNING_ROLL_UP_JOB = 'attendance.morning-roll-up';

/**
 * Runs every 5 minutes in `SCHOOL_TIMEZONE`; each school checks its own
 * `morningCutoffMinute` and executes at most once per local calendar day.
 */
export const MORNING_ROLL_UP_TICK_CRON = '0 */5 * * * *';

/** `morningCutoffMinute` is minutes past midnight; the runner reads cron in SCHOOL_TIMEZONE. */
export function morningRollUpCron(cutoffMinute: number): string {
  const minute = Math.min(Math.max(Math.trunc(cutoffMinute), 0), 1439);
  return `0 ${minute % 60} ${Math.floor(minute / 60)} * * *`;
}
