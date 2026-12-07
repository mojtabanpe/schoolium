/**
 * Strict allow-list sanitizer for dashboard-authored rich text.
 *
 * Angular's built-in sanitizer strips <video>/<iframe>, so facility content has to
 * be passed through `bypassSecurityTrustHtml`. Running it through this first keeps
 * that from becoming a stored-XSS hole if an admin account is ever compromised.
 */

const ALLOWED_TAGS = new Set([
  'p', 'br', 'hr', 'div', 'span',
  'strong', 'b', 'em', 'i', 'u', 's',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li', 'blockquote', 'pre', 'code',
  'a', 'img', 'video', 'source',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
]);

const ALLOWED_ATTRS: Record<string, Set<string>> = {
  a: new Set(['href', 'title', 'target', 'rel']),
  img: new Set(['src', 'alt', 'title', 'width', 'height', 'loading', 'decoding']),
  video: new Set(['src', 'controls', 'poster', 'width', 'height', 'preload']),
  source: new Set(['src', 'type']),
};

/** every element may carry these, whatever its tag */
const GLOBAL_ATTRS = new Set(['class', 'dir']);

/** dropped with their contents — unwrapping these would leak code as visible text */
const DROP_WHOLE = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template', 'link', 'meta',
]);

const SAFE_URL = /^(https?:|data:image\/|\/|\.\/|[^:]*$)/i;

function isSafeUrl(value: string): boolean {
  return SAFE_URL.test(value.trim());
}

/**
 * `doc` is the injected `DOCUMENT`. On the server (Domino) there is no
 * DOMParser, but `implementation.createHTMLDocument` parses HTML in both
 * environments, so callers must pass their injected document.
 */
export function sanitizeRichHtml(html: string, doc: Document): string {
  if (!html) return '';

  const doc2 = doc.implementation.createHTMLDocument('');
  doc2.body.innerHTML = html;
  const root = doc2.body;

  const walk = (node: Element) => {
    // iterate over a copy — the loop mutates the live child list
    for (const child of Array.from(node.children)) {
      const tag = child.tagName.toLowerCase();

      if (DROP_WHOLE.has(tag)) {
        child.remove();
        continue;
      }
      if (!ALLOWED_TAGS.has(tag)) {
        // keep the text, drop the element
        child.replaceWith(...Array.from(child.childNodes));
        continue;
      }

      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        const allowed =
          GLOBAL_ATTRS.has(name) || ALLOWED_ATTRS[tag]?.has(name) === true;

        if (!allowed) {
          child.removeAttribute(attr.name);
          continue;
        }
        if ((name === 'href' || name === 'src') && !isSafeUrl(attr.value)) {
          child.removeAttribute(attr.name);
        }
      }

      // An image inside dashboard-authored content is never the hero of the page —
      // it sits further down an announcement or an article body — so it waits until
      // the reader scrolls to it rather than competing with the cover photo. Set
      // here rather than in each template, because this body is one `innerHTML`.
      if (tag === 'img') {
        child.setAttribute('loading', 'lazy');
        child.setAttribute('decoding', 'async');
      }

      // external links should not hand the opener over to the target page
      if (tag === 'a' && child.getAttribute('target') === '_blank') {
        child.setAttribute('rel', 'noopener noreferrer');
      }

      walk(child);
    }
  };

  walk(root);
  return root.innerHTML;
}
