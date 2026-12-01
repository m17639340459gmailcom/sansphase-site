import assert from "node:assert/strict";
import test from "node:test";
import { bookCategoryGroups, filterBookCategory } from "../src/lib/book-category-query.ts";
import { queryBlogPosts } from "../src/lib/blog-query.ts";

const book = (slug, category, subcategory) => ({
  slug, category, subcategory, title: slug, tags: ["学习"],
  searchTerms: [category, subcategory].filter(Boolean), description: "", date: "2026-11-30",
});
const books = [
  book("agent", "ＡＩ", "入门"),
  book("video", "AI ", "影像"),
  book("classic", "古籍", "入门"),
  book("philosophy", "哲学"),
  book("legacy"),
];

test("main chips count their books once and scope repeated subcategory names to their own parent", () => {
  const groups = bookCategoryGroups(books, "未分类");
  assert.deepEqual(groups.map(({ key, count }) => [key, count]), [["ai", 2], ["古籍", 1], ["哲学", 1], ["", 1]]);
  assert.deepEqual(groups[0].children.map(({ label, count }) => [label, count]), [["入门", 1], ["影像", 1]]);
  assert.deepEqual(groups[1].children.map(({ label }) => label), ["入门"]);
  assert.deepEqual(groups[2].children, []);
});

test("main, child and search combine while unclassified titles remain accessible", () => {
  assert.equal(filterBookCategory(books, null, null), books);
  assert.deepEqual(filterBookCategory(books, "ai", null).map(({ slug }) => slug), ["agent", "video"]);
  assert.deepEqual(filterBookCategory(books, "古籍", "入门").map(({ slug }) => slug), ["classic"]);
  assert.deepEqual(filterBookCategory(books, "", null).map(({ slug }) => slug), ["legacy"]);
  assert.deepEqual(queryBlogPosts(filterBookCategory(books, "ai", null), { search: "影像" }).posts.map(({ slug }) => slug), ["video"]);
  assert.equal(queryBlogPosts(filterBookCategory(books, "ai", "入门"), { search: "影像" }).total, 0);
});

test("maintained labels remain selectable at zero count alongside existing categories", () => {
  const configured = [
    { name: "古籍", children: ["入门", "经部"] },
    { name: "AI", children: ["工具", "入门"] },
    { name: "语言", children: [] },
  ];
  const groups = bookCategoryGroups(books, "未分类", configured);
  assert.deepEqual(groups.map(({ label, count }) => [label, count]),
    [["古籍", 1], ["AI", 2], ["语言", 0], ["哲学", 1], ["未分类", 1]]);
  assert.deepEqual(groups[0].children.map(({ label, count }) => [label, count]), [["入门", 1], ["经部", 0]]);
  assert.deepEqual(groups[1].children.map(({ label, count }) => [label, count]), [["工具", 0], ["入门", 1], ["影像", 1]]);
  assert.deepEqual(filterBookCategory(books, "古籍", "经部"), []);
  assert.deepEqual(filterBookCategory(books, "语言", null), []);
});
