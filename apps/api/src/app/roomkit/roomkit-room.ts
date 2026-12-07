const ROOM_PREFIX_RE =
  /^s-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})--(.+)$/i;

/**
 * Namespace a meeting slug with its owning schoolId when sent to RoomKit / LiveKit
 * so two schools with the same meeting slug never collide in the same room.
 */
export function roomkitRoomName(slug: string, schoolId?: string): string {
  if (!schoolId) return slug;
  if (ROOM_PREFIX_RE.test(slug)) return slug;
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
