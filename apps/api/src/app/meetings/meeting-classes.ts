/**
 * The classes a meeting admits. A session may be held for several classes at once —
 * a merged lesson, or the principal meeting two sections — so the list lives in
 * `class_ids`, and `class_id` stays its first entry for everything that still reads
 * one class (and for meetings written before the list existed, which have only that).
 *
 * Takes any row that carries the pair: meetings, and the files and recordings that
 * copy them so the lesson's archive reaches every class it was held for.
 */
export function meetingClassIds(row: Record<string, unknown>): string[] {
  const list = Array.isArray(row['class_ids']) ? row['class_ids'].filter((id) => typeof id === 'string' && id) as string[] : [];
  if (list.length) return [...new Set(list)];
  return row['class_id'] ? [String(row['class_id'])] : [];
}
