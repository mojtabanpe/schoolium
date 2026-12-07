/** Kept apart from `parents-api.ts` so `parent-sheet.ts` stays free of Angular. */
export type ParentRelation = 'father' | 'mother' | 'guardian';

export const RELATION_LABELS: Record<ParentRelation, string> = { father: 'پدر', mother: 'مادر', guardian: 'سرپرست' };
