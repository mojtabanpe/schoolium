import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';

/** `public.site_occasions` — the public site's timeline rail, one row per occasion. */
export const OCCASIONS_TABLE = 'public.site_occasions';

/**
 * How long a passed occasion stays on the rail before the cleanup job removes it.
 * Not zero: the timeline greys a day out and labels it «برگزار شد», and a week of that
 * is what makes the rail read as a calendar rather than a list that begins at today.
 */
export const OCCASION_RETENTION_DAYS = 7;

@Injectable()
export class SiteContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /**
   * P9-1. Delete the occasions that are far enough in the past to be noise.
   *
   * The school never has to prune the rail by hand, which is the whole point: the
   * previous timeline was a hardcoded list of one month's occasions and went stale the
   * moment that month ended. Staff can still delete and edit rows from the dashboard —
   * this only takes care of the ones nobody would have remembered to remove.
   */
  async pruneOccasions(): Promise<string> {
    const cutoff = this.dayKey(-OCCASION_RETENTION_DAYS);
    const rows = await this.prisma.appRecord.findMany({ where: { sourceTable: OCCASIONS_TABLE } });
    const stale = rows.filter((row) => {
      const date = (row.payload as Record<string, unknown>)['date'];
      // A row with no usable date is left alone: it is a data problem for a human to
      // look at, and deleting what we cannot date would quietly destroy it.
      return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && date < cutoff;
    });
    if (!stale.length) return 'مناسبت منقضی‌شده‌ای برای حذف نبود';
    await this.prisma.appRecord.deleteMany({
      where: { sourceTable: OCCASIONS_TABLE, sourceId: { in: stale.map((row) => row.sourceId) } },
    });
    return `${stale.length} مناسبت گذشته حذف شد`;
  }

  /**
   * Today (plus `offsetDays`) as `YYYY-MM-DD` in the school's timezone. Dates on an
   * occasion are calendar days typed by a person in Tehran, so comparing them against
   * the container's UTC day would drop an occasion half a day early.
   */
  private dayKey(offsetDays = 0): string {
    const at = new Date(Date.now() + offsetDays * 86_400_000);
    const timeZone = this.config.get<string>('SCHOOL_TIMEZONE', 'Asia/Tehran');
    try {
      // `en-CA` is ISO-shaped (2026-09-20). A runtime built without the timezone data
      // throws rather than silently answering in UTC, so the fallback is explicit.
      return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
    } catch {
      return at.toISOString().slice(0, 10);
    }
  }
}
