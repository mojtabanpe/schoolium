const HEX = /^#[0-9a-f]{6}$/i;
export const DEFAULT_BRAND = '#1f6b3a';

/** Foreground (white/near-black) with the better contrast on `hex`. */
export function readableOn(hex: string): string {
  const safe = HEX.test(hex) ? hex : DEFAULT_BRAND;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(safe.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.4 ? '#0a0a0a' : '#ffffff';
}

/** CSS custom properties that re-theme Helm/Tailwind tokens for one school. */
export function brandVars(hex: string): Record<string, string> {
  const safe = HEX.test(hex) ? hex : DEFAULT_BRAND;
  const fg = readableOn(safe);
  return {
    '--primary': safe,
    '--primary-foreground': fg,
    '--ring': safe,
    '--brand-soft': `color-mix(in srgb, ${safe} 9%, white)`,
    '--brand-line': `color-mix(in srgb, ${safe} 22%, white)`,
  };
}
