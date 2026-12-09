export const SCHOOLIUM_APP_UA_TOKEN = 'SchooliumApp/';

const SCHOOLIUM_APP_UA_PATTERN = /\bSchooliumApp\/[^\s]+/i;

/**
 * Detects whether the current page is loaded inside the Schoolium native
 * Android WebView (which appends `SchooliumApp/<version>` to User-Agent).
 * Safe to call during SSR/non-browser execution (returns `false`).
 */
export function isSchooliumNativeApp(userAgent?: string): boolean {
  const ua =
    userAgent ??
    (typeof navigator !== 'undefined' ? (navigator.userAgent ?? '') : '');
  return SCHOOLIUM_APP_UA_PATTERN.test(ua);
}
