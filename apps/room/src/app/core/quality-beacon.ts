/**
 * Beacons leave on this cadence; the API keeps a report alive for 60s, so two
 * missed beacons drop the client from the online counts.
 */
export const QUALITY_BEACON_INTERVAL_MS = 30_000;

export interface QualityBeaconDeps {
  isAuthenticated: () => boolean;
  sample: () => Promise<object | null>;
  send: (slug: string, report: Record<string, unknown>) => void;
  intervalMs?: number;
  setIntervalFn?: (
    fn: () => void,
    ms: number,
  ) => ReturnType<typeof setInterval>;
  clearIntervalFn?: (timer: ReturnType<typeof setInterval>) => void;
}

export interface QualityBeaconController {
  start(slug: string, role: string): boolean;
  stop(): void;
}

/**
 * Pure controller for the room quality beacon. Skips starting and stops itself
 * whenever there is no authenticated user, so passcode guests (no JWT) never
 * hit the JWT-guarded `/meetings/:slug/quality` endpoint.
 */
export function createQualityBeacon(
  deps: QualityBeaconDeps,
): QualityBeaconController {
  const intervalMs = deps.intervalMs ?? QUALITY_BEACON_INTERVAL_MS;
  const setIntervalFn = deps.setIntervalFn ?? ((fn, ms) => setInterval(fn, ms));
  const clearIntervalFn =
    deps.clearIntervalFn ?? ((timer) => clearInterval(timer));

  let timer: ReturnType<typeof setInterval> | null = null;
  let slug = '';
  let role = 'other';

  const stop = (): void => {
    if (timer !== null) clearIntervalFn(timer);
    timer = null;
    slug = '';
    role = 'other';
  };

  const report = (): void => {
    if (!slug) return;
    if (!deps.isAuthenticated()) {
      stop();
      return;
    }
    const activeSlug = slug;
    const activeRole = role;
    void deps.sample().then((sample) => {
      if (!sample || slug !== activeSlug || !deps.isAuthenticated()) return;
      deps.send(activeSlug, {
        role: activeRole,
        ...(sample as Record<string, unknown>),
      });
    });
  };

  const start = (nextSlug: string, nextRole: string): boolean => {
    stop();
    if (!nextSlug || !deps.isAuthenticated()) return false;
    slug = nextSlug;
    role = nextRole;
    // first sample at once, so a class shows up in the dashboard before 30s pass
    report();
    timer = setIntervalFn(report, intervalMs);
    return true;
  };

  return { start, stop };
}
