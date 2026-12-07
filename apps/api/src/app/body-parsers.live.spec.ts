import { Body, Controller, Module, Post } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { useBodyParsers } from './body-parsers';
import { ROOMKIT_EVENTS_PATH } from './roomkit/roomkit-events.controller';

@Controller()
class Probe {
  @Post('data/query') query(@Body() body: unknown) { return { body }; }
  @Post('auth/login') login(@Body() body: unknown) { return { body }; }
  @Post('parents/import') import(@Body() body: { rows?: unknown[] }) {
    return { rows: body?.rows?.length ?? null };
  }
  @Post(ROOMKIT_EVENTS_PATH) events(@Body() body: unknown) {
    return { raw: Buffer.isBuffer(body) };
  }
}

@Module({ controllers: [Probe] })
class ProbeModule {}

describe('body parsing, over real HTTP', () => {
  let app: NestExpressApplication;
  let url = '';

  beforeAll(async () => {
    // Exactly as main.ts boots it.
    app = await NestFactory.create<NestExpressApplication>(ProbeModule, {
      bodyParser: false,
      logger: false,
    });
    useBodyParsers(app);
    app.setGlobalPrefix('api');
    await app.listen(0);
    url = await app.getUrl();
  });
  afterAll(async () => { await app.close(); });

  const post = (path: string, body: unknown) =>
    fetch(`${url}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  it('parses JSON on every ordinary route', async () => {
    // The 2026-10-26 outage: the parent import's own parser switched this off.
    const query = await post('/api/data/query', { table: 'classes', action: 'select' });
    expect(await query.json()).toEqual({ body: { table: 'classes', action: 'select' } });
    const login = await post('/api/auth/login', { username: 'a', password: 'b' });
    expect(await login.json()).toEqual({ body: { username: 'a', password: 'b' } });
  });

  it('parses form posts', async () => {
    const res = await fetch(`${url}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'username=a&password=b',
    });
    expect(await res.json()).toEqual({ body: { username: 'a', password: 'b' } });
  });

  it('lets only the parent import past 100 KB', async () => {
    const rows = Array.from({ length: 3000 }, (_, i) => ({ mobile: `0912${i}`, name: 'x'.repeat(40) }));
    expect(JSON.stringify({ rows }).length).toBeGreaterThan(150_000);
    const imported = await post('/api/parents/import', { rows });
    expect(await imported.json()).toEqual({ rows: 3000 });
    expect((await post('/api/data/query', { rows })).status).toBe(413);
  });

  it('hands the RoomKit webhook its raw bytes', async () => {
    const res = await post(`/api/${ROOMKIT_EVENTS_PATH}`, { event: 'room_finished' });
    expect(await res.json()).toEqual({ raw: true });
  });
});
