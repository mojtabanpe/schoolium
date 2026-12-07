import type { Request, Response } from 'express';
import { EventEmitter } from 'events';
import { MetricsService } from './metrics.service';

function fakeReq(partial: Partial<Request> = {}): Request {
  return partial as Request;
}

function fakeRes(statusCode = 200, writableFinished = true): Response {
  const res = new EventEmitter() as unknown as Response;
  res.statusCode = statusCode;
  res.writableFinished = writableFinished;
  return res;
}

describe('MetricsService', () => {
  let metrics: MetricsService;

  // A fresh registry per test so counters from one case never leak into another.
  beforeEach(() => {
    metrics = new MetricsService();
  });

  describe('routeLabel', () => {
    it('uses the Express route pattern, not the raw URL', () => {
      const req = fakeReq({
        baseUrl: '/api',
        route: { path: '/meetings/:id/join' },
      } as unknown as Partial<Request>);
      expect(metrics.routeLabel(req)).toBe('/api/meetings/:id/join');
    });

    it('collapses unrouted requests into a single label', () => {
      expect(metrics.routeLabel(fakeReq({ baseUrl: undefined }))).toBe('unmatched');
    });

    it('joins multi-pattern routes instead of emitting an array label', () => {
      const req = fakeReq({ route: { path: ['/one', '/two'] } } as unknown as Partial<Request>);
      expect(metrics.routeLabel(req)).toBe('/one|/two');
    });
  });

  describe('requestRecorder', () => {
    const next = () => undefined;

    it('records the status and duration on finish', async () => {
      const recorder = metrics.requestRecorder();
      const res = fakeRes();
      recorder(fakeReq({ method: 'GET', route: { path: '/api/health/ready' } }), res, next);

      res.emit('finish');
      const text = await metrics.registry.getSingleMetricAsString('gam_api_http_requests_total');
      expect(text).toContain('gam_api_http_requests_total{method="GET",route="/api/health/ready",status="200"} 1');
    });

    it('records 499 when the client aborts before the response finishes', async () => {
      const recorder = metrics.requestRecorder();
      const res = fakeRes(200, false);
      recorder(fakeReq({ method: 'POST', route: { path: '/api/meetings/join' } }), res, next);

      res.emit('close');
      const text = await metrics.registry.getSingleMetricAsString('gam_api_http_requests_total');
      expect(text).toContain('gam_api_http_requests_total{method="POST",route="/api/meetings/join",status="499"} 1');
    });

    it('counts each request once even when close follows finish', async () => {
      const recorder = metrics.requestRecorder();
      const res = fakeRes();
      recorder(fakeReq({ method: 'GET', route: { path: '/api/data/query' } }), res, next);

      res.emit('finish');
      res.emit('close');
      const text = await metrics.registry.getSingleMetricAsString('gam_api_http_requests_total');
      expect(text).toContain('route="/api/data/query"');
      expect(text).not.toContain('status="499"');
    });
  });
});
