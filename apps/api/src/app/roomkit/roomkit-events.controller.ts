import {
  BadRequestException,
  Controller,
  HttpCode,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { RoomkitEventsService, type RoomkitEvent } from './roomkit-events.service';

/** Path RoomKit posts to. Mirrored in the `express.raw` mount in `main.ts`. */
export const ROOMKIT_EVENTS_PATH = 'roomkit/events';

/**
 * RoomKit's own view of who was in a room and when they left. It is the only
 * authoritative one — our `meeting_sessions` rows are written by the browser,
 * and a browser that dies never writes the leave.
 */
@Controller(ROOMKIT_EVENTS_PATH)
export class RoomkitEventsController {
  constructor(
    private readonly events: RoomkitEventsService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Answers 200 as soon as the event is applied. RoomKit gives up after one
   * attempt and times out at 5s, so nothing slow belongs in this path.
   */
  @Post()
  @HttpCode(200)
  async handle(@Req() request: Request): Promise<{ ok: true }> {
    const raw = Buffer.isBuffer(request.body)
      ? request.body.toString('utf8')
      : null;
    if (!raw) throw new BadRequestException('بدنهٔ خام رویداد نیست.');

    this.verify(raw, request.header('x-roomkit-signature'));

    let event: RoomkitEvent;
    try {
      event = JSON.parse(raw) as RoomkitEvent;
    } catch {
      throw new BadRequestException('بدنهٔ رویداد JSON معتبر نیست.');
    }

    await this.events.apply(event);
    return { ok: true };
  }

  private verify(body: string, header: string | undefined): void {
    const secret = this.config.get<string>('ROOMKIT_WEBHOOK_SECRET');
    // Refuse rather than accept-anything: an unset secret would otherwise turn
    // this into an open endpoint that rewrites attendance.
    if (!secret) {
      throw new UnauthorizedException('ROOMKIT_WEBHOOK_SECRET تنظیم نشده است.');
    }
    const expected = Buffer.from(
      `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`,
    );
    const actual = Buffer.from(header ?? '');
    if (
      expected.length !== actual.length ||
      !timingSafeEqual(expected, actual)
    ) {
      throw new UnauthorizedException('امضای رویداد معتبر نیست.');
    }
  }
}
