/** Persian-calendar long date (e.g. «۱۵ آذر ۱۴۰۵»). */
export function faDate(iso: string): string {
  return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'long' }).format(
    new Date(iso),
  );
}

/** Plain-text excerpt cut on a word boundary. */
export function excerpt(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 20))}…`;
}
