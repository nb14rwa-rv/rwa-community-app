// Dependency-free name comparison for the family-head proposals.
// Tokens are lower-cased letters/digits; single-letter tokens (initials) are dropped; word order is ignored.
export function normalizeName(name) {
  return String(name ?? '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 1)
    .sort()
    .join(' ');
}

function levenshtein(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

// 0..100, unrounded (rounding would let 84.6 pass an 85 threshold). Names that normalise to nothing (blank, or only initials) never match anything.
export function similarity(x, y) {
  const a = normalizeName(x), b = normalizeName(y);
  if (!a || !b) return 0;
  if (a === b) return 100;
  return (1 - levenshtein(a, b) / Math.max(a.length, b.length)) * 100;
}

export const NAME_MATCH_THRESHOLD = 85;
export const sameName = (x, y) => similarity(x, y) >= NAME_MATCH_THRESHOLD;
