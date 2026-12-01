import test from "node:test";
import assert from "node:assert/strict";
import {
  validateArticle,
  assertAuthorOrigin,
  createAuthorService,
} from "../server/author-service.ts";
test("author writes reject untrusted origins, absent intent headers and injected CMS fields", () => {
  assert.throws(() =>
    assertAuthorOrigin(
      { origin: "https://evil.test", "x-author-request": "1" },
      "http://127.0.0.1:4176",
    ),
  );
  assert.throws(() =>
    assertAuthorOrigin(
      { origin: "http://127.0.0.1:4176" },
      "http://127.0.0.1:4176",
    ),
  );
  assertAuthorOrigin(
    { origin: "http://127.0.0.1:4176", "x-author-request": "1" },
    "http://127.0.0.1:4176",
  );
  const payload = validateArticle(
    {
      title: "文章",
      slug: "valid-title",
      body: "<p>Hello</p>",
      status: "published",
      user_created: "attacker",
      role: "admin",
      tags: ["one"],
    },
    "articles",
  );
  assert.equal(payload.status, undefined);
  assert.equal(payload.role, undefined);
  assert.equal(payload.user_created, undefined);
  assert.throws(() =>
    validateArticle({ title: "", slug: "wrong slug" }, "articles"),
  );
});
test("a different CMS user cannot become the personal website author", async () => {
  const service = createAuthorService({
    url: "http://127.0.0.1:8055",
    authorId: "owner",
    store: {identity:async()=>({id:'community-admin',first_name:'Other admin'})},
  });
  assert.equal(
    await service.identity({
      headers: { cookie: "sansphase_author_session=other-session" },
    }),
    null,
  );
});
test("an author can assign a child classification while preserving the book's ordinary tags", () => {
  const content = { title: "哲学入门", slug: "philosophy-guide", category: "  哲学 ", tags: ["阅读", "入门"] };
  const book = validateArticle({ ...content, subcategory: "  西方  哲学 " }, "resource-center");
  assert.equal(book.category, "哲学");
  assert.deepEqual(book.tags, ["阅读", "入门", { bookSubcategory: "西方 哲学" }]);
  assert.deepEqual(validateArticle(content, "resource-center").tags, content.tags);
  assert.deepEqual(validateArticle({ ...content, subcategory: " " }, "resource-center").tags, content.tags);
  assert.deepEqual(validateArticle({ ...content, subcategory: "西方哲学" }, "articles").tags, content.tags);
  const previous = { id: "book", category: book.category, tags: book.tags };
  assert.deepEqual(validateArticle(content, "resource-center", previous).tags, book.tags);
  assert.deepEqual(validateArticle({ ...content, category: "古籍" }, "resource-center", previous).tags, content.tags);
  assert.throws(() => validateArticle({ ...content, category: " ", subcategory: "西方哲学" }, "resource-center"), { status: 400 });
  assert.throws(() => validateArticle({ ...content, subcategory: { invalid: true } }, "resource-center"), { status: 400 });
  assert.throws(() => validateArticle({ ...content, subcategory: "长".repeat(81) }, "resource-center"), { status: 400 });
});

test("book trials accept only whole chapter counts and preserve edits from a draft for older editors", () => {
  const book = { title: "书籍", slug: "trial-book", category: "教程", vip_only: true };
  assert.equal(validateArticle({ ...book, trial_chapter_count: 1 }, "resource-center").trial_chapter_count, 1);
  assert.equal(validateArticle({ ...book, trial_chapter_count: null }, "resource-center").trial_chapter_count, 0);
  assert.equal(validateArticle(book, "resource-center").trial_chapter_count, 0);
  for (const value of [-1, 1.5, "2", false, [], Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => validateArticle({ ...book, trial_chapter_count: value }, "resource-center"), { status: 400 });
  }
  const previous = { id: "book", vip_only: true, trial_chapter_count: 1, pending_content: { trial_chapter_count: 2 } };
  assert.equal(validateArticle(book, "resource-center", previous).trial_chapter_count, 2);
  assert.equal(validateArticle({ ...book, vip_only: false }, "resource-center", previous).trial_chapter_count, 0);
  assert.equal(validateArticle({ ...book, trial_chapter_count: 1 }, "articles").trial_chapter_count, undefined);
});
