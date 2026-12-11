// Plain-text helpers for previews and search.

/** Removes Markdown syntax so a note can be shown as a one-line preview. */
export function stripMarkdown(source = '') {
  return String(source)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, '')
    .replace(/^\s*(?:[-*_]\s*){3,}$/gm, ' ')
    .replace(/[*~`|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function snippet(source, max = 90) {
  const text = stripMarkdown(source);
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** Splits a search box value into lowercase terms. Every term must match (AND search). */
export function parseTerms(query) {
  return String(query ?? '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

export function matchesTerms(terms, fields) {
  if (terms.length === 0) return true;
  const haystack = fields.filter(Boolean).join('\n').toLowerCase();
  return terms.every((term) => haystack.includes(term));
}
