import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createQualityBeacon,
  QUALITY_BEACON_INTERVAL_MS,
} from './quality-beacon.ts';

function createHarness(initialAuthenticated: boolean) {
  let authenticated = initialAuthenticated;
  let sampleCalls = 0;
  const sent: { slug: string; report: Record<string, unknown> }[] = [];
  const intervals: { fn: () => void; ms: number; cleared: boolean }[] = [];
  let sampleFn: () => Promise<object | null> = async () => ({
    quality: 'excellent',
    publishingCam: false,
  });

  const controller = createQualityBeacon({
    isAuthenticated: () => authenticated,
    sample: () => {
      sampleCalls++;
      return sampleFn();
    },
    send: (slug, report) => sent.push({ slug, report }),
    setIntervalFn: (fn, ms) => {
      const entry = { fn, ms, cleared: false };
      intervals.push(entry);
      return entry as unknown as ReturnType<typeof setInterval>;
    },
    clearIntervalFn: (timer) => {
      (timer as unknown as { cleared: boolean }).cleared = true;
    },
  });

  return {
    controller,
    setAuthenticated: (value: boolean) => {
      authenticated = value;
    },
    setSampleFn: (fn: () => Promise<object | null>) => {
      sampleFn = fn;
    },
    getSampleCalls: () => sampleCalls,
    sent,
    intervals,
  };
}

const flushMicrotasks = () =>
  new Promise<void>((resolve) => setImmediate(resolve));

describe('room quality beacon', () => {
  it('skips starting, sampling, and sending for guests (no logged-in user)', async () => {
    const h = createHarness(false);

    const started = h.controller.start('demo-math-room', 'guest');
    await flushMicrotasks();

    assert.equal(started, false);
    assert.equal(h.intervals.length, 0);
    assert.equal(h.getSampleCalls(), 0);
    assert.deepEqual(h.sent, []);
  });

  it('sends immediately and every 30s for an authenticated user', async () => {
    const h = createHarness(true);

    const started = h.controller.start('demo-math-room', 'attendee');
    await flushMicrotasks();

    assert.equal(started, true);
    assert.equal(h.intervals.length, 1);
    assert.equal(h.intervals[0].ms, QUALITY_BEACON_INTERVAL_MS);
    assert.equal(h.intervals[0].cleared, false);
    assert.deepEqual(h.sent, [
      {
        slug: 'demo-math-room',
        report: {
          role: 'attendee',
          quality: 'excellent',
          publishingCam: false,
        },
      },
    ]);

    // Trigger one 30s tick
    h.intervals[0].fn();
    await flushMicrotasks();

    assert.equal(h.sent.length, 2);
    h.controller.stop();
    assert.equal(h.intervals[0].cleared, true);
  });

  it('stops automatically if the user signs out mid-session', async () => {
    const h = createHarness(true);

    h.controller.start('demo-math-room', 'host');
    await flushMicrotasks();
    assert.equal(h.sent.length, 1);

    h.setAuthenticated(false);
    h.intervals[0].fn();
    await flushMicrotasks();

    assert.equal(h.intervals[0].cleared, true);
    assert.equal(h.sent.length, 1);
    assert.equal(h.getSampleCalls(), 1);
  });

  it('drops an in-flight sample if stopped or signed out before it resolves', async () => {
    const h = createHarness(true);
    let resolveSample: ((value: object | null) => void) | null = null;
    h.setSampleFn(
      () =>
        new Promise((resolve) => {
          resolveSample = resolve;
        }),
    );

    h.controller.start('demo-math-room', 'attendee');
    assert.equal(h.getSampleCalls(), 1);

    h.controller.stop();
    resolveSample?.({ quality: 'good', publishingCam: true });
    await flushMicrotasks();

    assert.deepEqual(h.sent, []);
  });
});
