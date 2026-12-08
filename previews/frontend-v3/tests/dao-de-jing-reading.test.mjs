import assert from "node:assert/strict";
import test from "node:test";
import { daoDeJingSections, isDaoDeJingContinuous } from "../src/lib/dao-de-jing-reading.ts";

const slug = "dao-de-jing";
const chapters = Array.from({ length: 81 }, (_, index) => ({
  id: `chapter-${String(index + 1).padStart(2, "0")}`,
  parts: 1,
  locked: false,
  requiresVip: false,
}));
const book = { category: "古籍", vipOnly: false, locked: false, trialChapterCount: 0, chapters };

test("the published Dao De Jing opens as two volumes with the documented starting chapters", () => {
  assert.equal(isDaoDeJingContinuous(slug, book), true);
  assert.deepEqual(daoDeJingSections.map(({ start, label }) => [start, label, chapters[start].id]), [
    [0, "daoJing", "chapter-01"],
    [37, "deJing", "chapter-38"],
  ]);
});

test("partial manifests defer the part count for chapters outside the selected chapter", () => {
  const partial = chapters.map((chapter, index) => ({ ...chapter, parts: index === 37 ? 1 : 0 }));
  assert.equal(isDaoDeJingContinuous(slug, { ...book, chapters: partial }), true);
});

test("the continuous layout is limited to the known classical book and canonical chapter order", () => {
  assert.equal(isDaoDeJingContinuous("shan-hai-jing", book), false);
  assert.equal(isDaoDeJingContinuous(slug, { ...book, category: "哲学" }), false);
  assert.equal(isDaoDeJingContinuous(slug, { ...book, chapters: chapters.slice(0, -1) }), false);
  assert.equal(isDaoDeJingContinuous(slug, { ...book, chapters: [...chapters, chapters[80]] }), false);
  assert.equal(isDaoDeJingContinuous(slug, { ...book, chapters: [chapters[1], chapters[0], ...chapters.slice(2)] }), false);
  assert.equal(isDaoDeJingContinuous(slug, { ...book, chapters: [{ ...chapters[0], id: "chapter-1" }, ...chapters.slice(1)] }), false);
});

test("restricted books, restricted chapters, and chapters with different part counts keep the normal reader", () => {
  for (const state of [{ locked: true }, { vipOnly: true }, { trialChapterCount: 37 }]) {
    assert.equal(isDaoDeJingContinuous(slug, { ...book, ...state }), false);
  }
  for (const state of [{ locked: true, parts: 0 }, { requiresVip: true }, { parts: 2 }]) {
    const changed = [...chapters.slice(0, 37), { ...chapters[37], ...state }, ...chapters.slice(38)];
    assert.equal(isDaoDeJingContinuous(slug, { ...book, chapters: changed }), false);
  }
});
