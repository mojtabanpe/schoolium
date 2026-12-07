/** Job name and schedule shared by the module (registration) and the service (reschedule). */
export const MORNING_ROLL_UP_JOB = 'attendance.morning-roll-up';

/** `morningCutoffMinute` is minutes past midnight; the runner reads cron in SCHOOL_TIMEZONE. */
export function morningRollUpCron(cutoffMinute: number): string {
  const minute = Math.min(Math.max(Math.trunc(cutoffMinute), 0), 1439);
  return `0 ${minute % 60} ${Math.floor(minute / 60)} * * *`;
}
