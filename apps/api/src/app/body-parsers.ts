import type { NestExpressApplication } from '@nestjs/platform-express';
import { json, raw, urlencoded } from 'express';
import { ROOMKIT_EVENTS_PATH } from './roomkit/roomkit-events.controller';

export const PARENT_IMPORT_PATH = '/api/parents/import';

/**
 * Every body parser the API uses, in the order they must run. Create the app with
 * `bodyParser: false` and call this before `listen`.
 *
 * Nest's own parsers cannot be mixed with route-scoped ones: Nest installs its
 * global JSON parser only if no middleware named `jsonParser` is on the app yet,
 * and `express.json()` for a single route has exactly that name. Mounting the
 * parent import's larger limit that way silently turned JSON parsing off for every
 * other route — `/data/query`, login and token refresh all received an undefined
 * body, and the whole panel showed empty lists (2026-10-26).
 *
 * A body-parser skips a request an earlier one already parsed, so a route-scoped
 * parser has to come before the global one of its type.
 */
export function useBodyParsers(app: NestExpressApplication): void {
  // RoomKit signs the exact bytes it sent, so this one route must keep them.
  app.use(`/api/${ROOMKIT_EVENTS_PATH}`, raw({ type: 'application/json' }));
  // A parent import previews the whole spreadsheet in one request — a school's worth
  // of rows is a few hundred KB, past the 100 KB default. Only this route is raised.
  app.use(PARENT_IMPORT_PATH, json({ limit: '5mb' }));
  app.use(json());
  app.use(urlencoded({ extended: true }));
}
