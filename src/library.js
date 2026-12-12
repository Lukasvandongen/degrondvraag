// Keep URL defaults specific to each filter. A search can itself be "all".
export function changeFilters(params, changes) {
  const next = new URLSearchParams(params);
  const defaults = { category: "all", sort: "newest" };
  for (const [key, value] of Object.entries(changes)) {
    if (!value || defaults[key] === value) next.delete(key);
    else next.set(key, value);
  }
  return next;
}

export const fold = (text) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function searchTerms(value) {
  return [...new Set(fold(value).trim().split(/\s+/).filter(Boolean))];
}

export function matchesEssay(essay, terms) {
  return terms.every((term) => essay.searchText.includes(term));
}

// Preserve the spelling from the essay, even for an unaccented query.
export function highlightedParts(text, terms) {
  if (!terms.length || !text) return [text];
  const normalized = fold(text);
  const ranges = [];
  for (const term of terms) {
    for (
      let i = normalized.indexOf(term);
      i !== -1;
      i = normalized.indexOf(term, i + term.length)
    ) {
      ranges.push([i, i + term.length]);
    }
  }
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const parts = [];
  let start = 0;
  for (const [left, right] of ranges) {
    if (left < start) continue;
    parts.push(text.slice(start, left), text.slice(left, right));
    start = right;
  }
  return [...parts, text.slice(start)];
}

export function searchExcerpt(essay, terms) {
  const { displayExcerpt, displayTitle, bodyText } = essay;
  if (!terms.length) return displayExcerpt;
  const summary = fold(displayTitle + " " + displayExcerpt);
  const term = terms.find(
    (word) => !summary.includes(word) && essay.foldedBody.includes(word),
  );
  if (!term) return displayExcerpt;
  const at = essay.foldedBody.indexOf(term);
  const from = at > 48 ? bodyText.lastIndexOf(" ", at - 35) + 1 : 0;
  const end = bodyText.indexOf(" ", at + term.length + 80);
  return (
    (from ? "… " : "") +
    bodyText.slice(from, end < 0 ? undefined : end) +
    (end < 0 ? "" : " …")
  );
}

export function getPreference(key, storage = "localStorage") {
  try {
    return window[storage].getItem(key);
  } catch {
    return null;
  }
}

export function savePreference(key, value, storage = "localStorage") {
  try {
    window[storage].setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function savedEssays(raw) {
  try {
    const ids = JSON.parse(raw);
    if (Array.isArray(ids))
      return new Set(ids.filter((id) => typeof id === "string"));
  } catch {
    // Older or damaged preferences should never prevent access to the archive.
  }
  return new Set();
}

export function readingPercent(top, bottom, viewportHeight, toolbar) {
  const length = bottom - top - (viewportHeight - toolbar);
  if (bottom <= viewportHeight) return 100;
  if (top >= toolbar || length <= 0) return 0;
  return Math.min(99, Math.round(((toolbar - top) / length) * 100));
}
