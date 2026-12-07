import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { throttlerOptions } from './throttling';

@Controller()
class Probe {
  @Get('auth/login') login() { return { ok: true }; }
  @Get('health/ready') health() { return { ok: true }; }
  @Get('students') students() { return { ok: true }; }
}

@Module({
  imports: [ThrottlerModule.forRoot(throttlerOptions)],
  controllers: [Probe],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
class ProbeModule {}

describe('rate limiting, over real HTTP', () => {
  let app: NestExpressApplication;
  let url = '';

  beforeAll(async () => {
    app = await NestFactory.create<NestExpressApplication>(ProbeModule, { logger: false });
    app.set('trust proxy', 1);
    app.setGlobalPrefix('api');
    await app.listen(0);
    url = await app.getUrl();
  });
  afterAll(async () => { await app.close(); });

  const hit = async (path: string, ip: string) =>
    (await fetch(`${url}${path}`, { headers: { 'X-Forwarded-For': ip } })).status;

  it('locks a password guesser out after ten tries, per IP', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 13; i += 1) codes.push(await hit('/api/auth/login', '203.0.113.9'));
    expect(codes.filter((c) => c === 200)).toHaveLength(10);
    expect(codes.slice(10)).toEqual([429, 429, 429]);
    // A second address is unaffected: the key is the forwarded client, not the proxy.
    expect(await hit('/api/auth/login', '198.51.100.4')).toBe(200);
  }, 20_000);

  it('leaves the health probe and ordinary traffic alone', async () => {
    const health: number[] = [];
    for (let i = 0; i < 15; i += 1) health.push(await hit('/api/health/ready', '203.0.113.9'));
    expect([...new Set(health)]).toEqual([200]);
    expect(await hit('/api/students', '203.0.113.9')).toBe(200);
  }, 20_000);
});
