import test from "node:test";
import assert from "node:assert/strict";
import {
  changeFilters,
  fold,
  matchesEssay,
  searchTerms,
  searchExcerpt,
  highlightedParts,
  savedEssays,
  readingPercent,
  getPreference,
  savePreference,
} from "../src/library.js";

test("search retains literal filter defaults, including while typing alles", () => {
  const params = new URLSearchParams("category=AI&sort=short&lang=en&saved=1");
  for (const q of ["a", "al", "all", "alle", "alles", "newest"]) {
    assert.equal(changeFilters(params, { q }).get("q"), q);
  }
  assert.equal(
    changeFilters(params, { category: "all", sort: "newest" }).toString(),
    "lang=en&saved=1",
  );
  assert.equal(params.get("sort"), "short");
});

test("terms can match different fields and ignore accents and case", () => {
  const terms = searchTerms("  IDEEËN   moraal ideeën ");
  const entry = { searchText: fold("Over moraal. Twee ideeen.") };
  assert.deepEqual(terms, ["ideeen", "moraal"]);
  assert.ok(matchesEssay(entry, terms));
  assert.equal(matchesEssay(entry, [...terms, "andere"]), false);
});

test("a body-only hit shows the original spelling in context", () => {
  const bodyText =
    "Een lange inleiding. ".repeat(9) +
    "Wat is ethiek? Eén vraag over ideeën en overtuigingen. " +
    "Nog een zin. ".repeat(12);
  const entry = {
    displayTitle: "Taal",
    displayExcerpt: "Een essay.",
    bodyText,
    foldedBody: fold(bodyText),
  };
  const terms = searchTerms("taal ideeen");
  const snippet = searchExcerpt(entry, terms);
  assert.match(snippet, /^… .*ideeën.* …$/);
  assert.equal(highlightedParts(snippet, terms)[1], "ideeën");
  assert.equal(searchExcerpt(entry, ["taal"]), entry.displayExcerpt);
});

test("highlights preserve punctuation and avoid overlapping slices", () => {
  const parts = highlightedParts("Allemaal [AI] en AI.", [
    "all",
    "allemaal",
    "[ai]",
    "ai",
  ]);
  assert.deepEqual(parts, ["", "Allemaal", " ", "[AI]", " en ", "AI", "."]);
});

test("reading progress is based on the visible end of the text", () => {
  assert.equal(readingPercent(220, 2420, 800, 80), 0);
  assert.equal(readingPercent(-660, 1540, 800, 80), 50);
  assert.equal(readingPercent(-1400, 800, 800, 80), 100);
  assert.equal(readingPercent(200, 580, 800, 80), 100);
});

test("missing or corrupted preferences do not disable the page", () => {
  assert.equal(getPreference("language"), null);
  assert.equal(savePreference("language", "nl"), false);
  for (const raw of ["{", "null", null, "{}"])
    assert.equal(savedEssays(raw).size, 0);
  assert.deepEqual([...savedEssays('["one",3,"two","one"]')], ["one", "two"]);
});
