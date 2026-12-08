export interface UtmParams {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
}

const STORAGE_KEY = 'schoolium.utm';
const MAX_LEN = 120;

const PARAM_MAP: ReadonlyArray<readonly [string, keyof UtmParams]> = [
  ['utm_source', 'utmSource'],
  ['utm_medium', 'utmMedium'],
  ['utm_campaign', 'utmCampaign'],
  ['utm_content', 'utmContent'],
  ['utm_term', 'utmTerm'],
];

/**
 * Capture UTM query parameters from the landing URL into `sessionStorage` so
 * they survive in-session navigation before the visitor submits the request form.
 */
export function captureUtmFromLocation(): UtmParams {
  if (typeof window === 'undefined') return {};
  const existing = readStoredUtm();
  const params = new URLSearchParams(window.location.search);
  const incoming: UtmParams = {};
  let hasIncoming = false;

  for (const [queryKey, field] of PARAM_MAP) {
    const raw = params.get(queryKey)?.trim();
    if (raw) {
      incoming[field] = raw.slice(0, MAX_LEN);
      hasIncoming = true;
    }
  }

  if (!hasIncoming) return existing;

  const merged: UtmParams = { ...existing, ...incoming };
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Private browsing or disabled storage: keep in-memory return value only.
  }
  return merged;
}

export function readStoredUtm(): UtmParams {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: UtmParams = {};
    for (const [, field] of PARAM_MAP) {
      const val = parsed[field];
      if (typeof val === 'string' && val.trim()) {
        clean[field] = val.trim().slice(0, MAX_LEN);
      }
    }
    return clean;
  } catch {
    return {};
  }
}
