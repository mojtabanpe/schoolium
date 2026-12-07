const ROOM_PREFIX_RE =
  /^s-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})--(.+)$/i;

/**
 * Any slug starting with `s-` and containing `--` is reserved for the
 * `s-<schoolId>--<slug>` RoomKit namespace prefix and must be rejected on create/update.
 */
const RESERVED_SLUG_RE = /^s-.*--/i;

export function isReservedMeetingSlug(slug: string): boolean {
  return RESERVED_SLUG_RE.test(slug);
}

/**
 * Namespace a meeting slug with its owning schoolId when sent to RoomKit / LiveKit
 * so two schools with the same meeting slug never collide in the same room.
 *
 * ALWAYS prefixes when `schoolId` is present — never trusts a caller-supplied slug
 * that already looks like `s-<otherSchoolId>--...`.
 */
export function roomkitRoomName(slug: string, schoolId?: string): string {
  if (!schoolId) return slug;
  return `s-${schoolId}--${slug}`;
}

/**
 * Parse a RoomKit room name back into `{ schoolId, slug }`.
 * Legacy unprefixed rooms return `{ schoolId: null, slug: room }`.
 */
export function parseRoomkitRoomName(room: string): {
  schoolId: string | null;
  slug: string;
} {
  const match = ROOM_PREFIX_RE.exec(room);
  if (!match) return { schoolId: null, slug: room };
  return { schoolId: match[1].toLowerCase(), slug: match[2] };
}
