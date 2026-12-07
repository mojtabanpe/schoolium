import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { Counter, Histogram, collectDefaultMetrics, Registry } from 'prom-client';
import type { NextFunction, Request, Response } from 'express';
import * as http from 'http';

/**
 * Application metrics, exposed on a dedicated HTTP server (METRICS_PORT, default
 * 9100) that is never published to the host: Prometheus scrapes it over the
 * docker network only. Keeping /metrics off the public port means nginx cannot
 * leak it to the internet and no auth layer is needed for it.
 */
@Injectable()
export class MetricsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(MetricsService.name);
  readonly registry = new Registry();

  private readonly httpRequestsTotal: Counter<'method' | 'route' | 'status'>;
  private readonly httpRequestDuration: Histogram<'method' | 'route' | 'status'>;
  private server: http.Server | null = null;

  constructor() {
    collectDefaultMetrics({ register: this.registry, prefix: 'gam_api_' });

    this.httpRequestsTotal = new Counter({
      name: 'gam_api_http_requests_total',
      help: 'Total HTTP requests by method, route pattern and status code. Client-side aborts are recorded with status "499".',
      labelNames: ['method', 'route', 'status'],
      registers: [this.registry],
    });
    this.httpRequestDuration = new Histogram({
      name: 'gam_api_http_request_duration_seconds',
      help: 'HTTP request duration in seconds by method, route pattern and status code.',
      labelNames: ['method', 'route', 'status'],
      // Wide tail up to 30s: the morning login/queue spikes ran into minutes,
      // but those show up as request volume, not as a useful latency bucket.
      buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30],
      registers: [this.registry],
    });
  }

  /**
   * Route label from the Express routing result (available by the time the
   * response finishes, even though the middleware runs before routing), so the
   * label is a pattern like `/api/meetings/:id/join` — never the raw URL with
   * ids in it, which would explode label cardinality. Unrouted requests
   * (404s, errors before routing) collapse into one `unmatched` label.
   */
  routeLabel(req: Request): string {
    const route = req.route?.path;
    if (!route) return 'unmatched';
    const path = Array.isArray(route) ? route.join('|') : route;
    return `${req.baseUrl ?? ''}${path}`;
  }

  observeRequest(method: string, route: string, status: string, seconds: number): void {
    const labels = { method, route, status };
    this.httpRequestsTotal.inc(labels);
    this.httpRequestDuration.observe(labels, seconds);
  }

  /** Express middleware measuring every request that reaches the app router. */
  requestRecorder(): (req: Request, res: Response, next: NextFunction) => void {
    return (req, res, next) => {
      const start = process.hrtime.bigint();
      let recorded = false;
      const record = (status: string) => {
        if (recorded) return;
        recorded = true;
        const seconds = Number(process.hrtime.bigint() - start) / 1e9;
        this.observeRequest(req.method, this.routeLabel(req), status, seconds);
      };
      res.on('finish', () => record(String(res.statusCode)));
      // nginx logs 499 when the client gives up; inside the API the same event
      // is a 'close' that never saw 'finish'.
      res.on('close', () => {
        if (!res.writableFinished) record('499');
      });
      next();
    };
  }

  onApplicationBootstrap(): void {
    const port = Number(process.env.METRICS_PORT ?? 9100);
    this.server = http.createServer((_, res) => {
      this.registry
        .metrics()
        .then((body) => {
          res.setHeader('Content-Type', this.registry.contentType);
          res.end(body);
        })
        .catch((error) => {
          this.logger.error(`Failed to render metrics: ${error}`);
          res.statusCode = 500;
          res.end();
        });
    });
    // A busy metrics port must never take the API down with it.
    this.server.on('error', (error) => {
      this.logger.error(`Metrics server failed to listen on ${port}: ${error}`);
      this.server = null;
    });
    this.server.listen(port);
    this.logger.log(`Metrics exposed on internal port ${port} (not published)`);
  }

  onApplicationShutdown(): void {
    this.server?.close();
    this.server = null;
  }
}
