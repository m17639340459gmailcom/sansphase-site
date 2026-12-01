import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { readSiteContent, readSiteReaderUid } from "../src/lib/site-reader-request.ts";

const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    const local = ["./site-articles", "./site-publication-date", "./site-reader-request", "./site-book-position", "./utils"];
    return nextResolve(local.includes(specifier) ? specifier + ".ts" : specifier, context);
  },
});
const { readSiteBooks, readSiteBook, readSiteBookPart, readBrowserBookPart } = await import("../src/lib/site-books.ts");
const { siteBookPosition, siteBookPositionQuery } = await import("../src/lib/site-book-position.ts");
const { bookChapterReadingTime } = await import("../src/lib/book-reading-time.ts");
hook.deregister();

const origin = "http://localhost:4315";
const cookie = "unused=private; sansphase_reader_session=reader.session; next-intl=zh; sansphase_author_session=author.session";
const id = "published-book";
const media = "/api/media/a2f300fa-e0ba-456c-a463-367762ae6c22";
const summary = { id, title: "测试书目", summary: "介绍", tags: ["样例"], category: "图书", date: "2026-10-01T16:00:00Z", vipOnly: true, coverSrc: media + "?w=960&view=content" };
const chapter = { id: "chapter-one", title: "第一章", parts: 3 };
const book = { revision: "existing-revision", chapters: [chapter] };

test("VIP assistance shows only the current reader's UID from the private session endpoint", async () => {
  const uid = await readSiteReaderUid(origin, cookie, async (url, init) => {
    assert.equal(url.href, `${origin}/api/reader/session`);
    assert.equal(init.headers.get("cookie"), "sansphase_reader_session=reader.session");
    assert.equal(init.cache, "no-store");
    assert.equal(init.redirect, "error");
    return Response.json({ uid: "980001", email: "private@example.test" });
  });
  assert.equal(uid, "980001");
  assert.equal(await readSiteReaderUid(origin, null, () => assert.fail("anonymous UID lookup")), null);
  assert.equal(await readSiteReaderUid(origin, cookie, async () => Response.json({ uid: "invalid" })), null);
  assert.equal(await readSiteReaderUid(origin, cookie, async () => new Response(null, { status: 503 })), null);
});

test("chapter reading time uses the text of all fragments and omits image-only chapters", () => {
  assert.equal(bookChapterReadingTime([
    `<p>${"书".repeat(350)}</p>`,
    `<p>${"籍".repeat(700)}</p>`,
  ], "zh"), 3);
  assert.equal(bookChapterReadingTime(["<p>&nbsp;</p><p><img src='/illust.webp' alt='Illustration'></p>"], "en"), null);
  assert.equal(bookChapterReadingTime([
    `<p>${"one ".repeat(219)}one</p><p>${"two ".repeat(329)}two</p>`,
  ], "en"), 3);
});

test("the protected request forwards only reader and owner sessions to the configured API", async () => {
  await readSiteContent(origin, new URLSearchParams({ view: "detail", id }), cookie, async (url, init) => {
    assert.equal(url.origin, origin);
    assert.equal(url.pathname, "/api/content");
    assert.equal(url.searchParams.get("id"), id);
    assert.equal(init.headers.get("cookie"), "sansphase_reader_session=reader.session; sansphase_author_session=author.session");
    assert.equal(init.cache, "no-store");
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    assert.ok(init.signal instanceof AbortSignal);
    return new Response();
  });
});

test("the catalogue collects paginated published summaries, never book bodies", async () => {
  const requests = [];
  const remaining = Array.from({ length: 11 }, (_, index) => ({ ...summary, id: "extra-" + index }));
  const result = await readSiteBooks(origin, cookie, async (url) => {
    assert.equal(url.searchParams.get("kind"), "resource-center");
    assert.equal(url.searchParams.get("view"), "list");
    assert.equal(url.searchParams.has("public"), false);
    const page = Number(url.searchParams.get("page"));
    requests.push(page);
    const items = page === 1 ? [{ ...summary, subcategory: " 经史 ", bodyHTML: "<p>hidden</p>", locked: true }, ...remaining] : [{ ...summary, id: "last" }];
    return Response.json({ items, page, pages: 2, total: 13 });
  });
  assert.deepEqual(requests, [1, 2]);
  assert.equal(result.status, "ready");
  assert.equal(result.books.length, 13);
  assert.equal(result.books[0].date, "2026-10-02");
  assert.equal(result.books[0].locked, true);
  assert.equal(result.books[0].subcategory, "经史");
  assert.equal(result.books[1].subcategory, undefined);
  assert.equal(result.books[0].cover, summary.coverSrc);
  for (const entry of result.books) assert.equal(Object.hasOwn(entry, "bodyHTML"), false);
  const guest = await readSiteBooks(origin, null, async () => new Response(null, { status: 401 }));
  assert.deepEqual(guest, { status: "sign-in" });
});

test("the catalogue retains maintained labels even when no books have been assigned", async () => {
  const bookCategories = [{ name: "古籍", children: ["经部"] }, { name: "AI", children: [] }];
  const result = await readSiteBooks(origin, cookie, async () => Response.json({ items: [], page: 1, pages: 1, total: 0, bookCategories }));
  assert.deepEqual(result, { status: "ready", books: [], bookCategories });
});

test("an unavailable or inconsistent book catalogue returns the shelf error state", async () => {
  const serviceUnavailable = await readSiteBooks(origin, cookie, async () => new Response(null, { status: 503 }));
  assert.deepEqual(serviceUnavailable, { status: "unavailable" });

  const remaining = Array.from({ length: 11 }, (_, index) => ({ ...summary, id: "extra-" + index }));
  const catalogueChanged = await readSiteBooks(origin, cookie, async (url) => {
    const page = Number(url.searchParams.get("page"));
    return page === 1
      ? Response.json({ items: [summary, ...remaining], page, pages: 2, total: 13 })
      : Response.json({ items: [{ ...summary, id: "last" }, { ...summary, id: "new-book" }], page, pages: 2, total: 14 });
  });
  assert.deepEqual(catalogueChanged, { status: "unavailable" });
});

test("book detail respects guest, missing, and active VIP eligibility from the backend", async () => {
  const load = (response, selectedChapter = "") => readSiteBook(origin, cookie, id, selectedChapter, async (url) => {
    assert.deepEqual(Object.fromEntries(url.searchParams), { view: "detail", kind: "resource-center", id, chapter: selectedChapter });
    return response;
  });
  assert.deepEqual(await load(new Response(null, { status: 401 })), { status: "sign-in" });
  assert.deepEqual(await load(new Response(null, { status: 404 })), { status: "missing" });
  const locked = await load(Response.json({ code: "VIP_REQUIRED", item: { ...summary, locked: true, book, downloadUrl: media + "?download=1" } }, { status: 403 }));
  assert.equal(locked.status, "vip-required");
  assert.equal(locked.book.title, summary.title);
  assert.equal(Object.hasOwn(locked.book, "chapters"), false);
  assert.equal(Object.hasOwn(locked.book, "download"), false);
  assert.deepEqual(await load(Response.json({ item: { ...summary, id: "another-book", book } })), { status: "missing" });
  const allowed = await load(Response.json({ item: { ...summary, book, downloadUrl: media + "?download=1" } }));
  assert.equal(allowed.status, "ready");
  assert.equal(allowed.book.download, media + "?download=1");
  assert.equal(allowed.book.chapters[0].id, chapter.id);
  const withIdentity = await load(Response.json({ item: { ...summary, recordId: 381, book } }));
  assert.equal(withIdentity.book.readingKey, "381");
  assert.deepEqual(await load(Response.json({ item: { ...summary, book } }), "unknown-chapter"), { status: "missing" });
  assert.deepEqual(await readSiteBook(origin, cookie, "../invalid", "", async () => assert.fail("no request expected")), { status: "missing" });
});

test("mixed books retain trial navigation and keep locked chapter details out of the reader", async () => {
  const mixed = { ...summary, trialChapterCount: 1 };
  const premiumChapter = {
    id: "members-only",
    title: "第二章",
    requiresVip: true,
    locked: true,
    parts: 0,
    headings: [{ title: "Protected heading", level: 2, block: "protected-block", offset: 0 }],
  };
  const withMixedBook = (chapters) => Response.json({ item: {
    ...mixed, book: { ...book, chapters }, downloadUrl: media + "?download=1",
  } });
  const shelf = await readSiteBooks(origin, cookie, async () => Response.json({ items: [mixed], page: 1, pages: 1, total: 1 }));
  assert.equal(shelf.books[0].trialChapterCount, 1);
  assert.equal(shelf.books[0].locked, false);
  const ordinary = await readSiteBook(origin, cookie, id, chapter.id, async () => withMixedBook([chapter, premiumChapter]));
  assert.equal(ordinary.status, "ready");
  assert.equal(ordinary.book.trialChapterCount, 1);
  assert.equal(ordinary.book.chapters[0].parts, 3);
  assert.equal(ordinary.book.chapters[0].requiresVip, false);
  assert.deepEqual(ordinary.book.chapters[1], { ...premiumChapter, headings: [] });
  assert.equal(ordinary.book.download, null);
  const noRequest = async () => assert.fail("locked chapters must not request body fragments");
  assert.deepEqual(await readSiteBookPart(origin, cookie, id, book.revision, ordinary.book.chapters[1], 0, noRequest), { status: "vip-required" });

  const member = await readSiteBook(origin, cookie, id, premiumChapter.id,
    async () => withMixedBook([chapter, { ...premiumChapter, locked: false, parts: 1 }]));
  assert.equal(member.status, "ready");
  assert.equal(member.book.download, media + "?download=1");
  assert.equal(member.book.chapters[1].requiresVip, true);
  assert.equal(member.book.chapters[1].locked, false);
  assert.equal(member.book.chapters[1].headings.length, 1);
});

test("chapter passage validates the edition and fragments before rendering body HTML", async () => {
  const fragment = { chapter: chapter.id, revision: book.revision, part: 1, parts: chapter.parts, html: "<p>第二页</p>" };
  const read = (response) => readSiteBookPart(origin, cookie, id, book.revision, chapter, 1, async (url) => {
    assert.deepEqual(Object.fromEntries(url.searchParams), { view: "book-part", kind: "resource-center", id, chapter: chapter.id, part: "1" });
    return response;
  });
  assert.deepEqual(await read(Response.json(fragment)), { status: "ready", html: fragment.html, part: 1, relocated: false });
  assert.deepEqual(await read(Response.json({ ...fragment, revision: "updated" })), { status: "changed" });
  assert.deepEqual(await read(Response.json({ ...fragment, part: 2 })), { status: "changed" });
  assert.deepEqual(await read(new Response(null, { status: 401 })), { status: "sign-in" });
  assert.deepEqual(await read(Response.json({ code: "VIP_REQUIRED" }, { status: 403 })), { status: "vip-required" });
});

test("bookmark coordinates use the existing relocation request and cannot choose an arbitrary URL", async () => {
  assert.equal(siteBookPosition("bad/block", "0"), null);
  assert.equal(siteBookPosition("block-abc", ["1", "2"]), null);
  assert.equal(siteBookPosition("block-abc", "-1"), null);
  assert.equal(siteBookPosition("block-abc", "9007199254740992"), null);
  const position = siteBookPosition("block-abc", "1072");
  assert.equal(siteBookPositionQuery(position), "block=block-abc&offset=1072");
  const result = await readSiteBookPart(origin, cookie, id, book.revision, chapter, position, async (url) => {
    assert.equal(url.searchParams.get("block"), "block-abc");
    assert.equal(url.searchParams.get("offset"), "1072");
    assert.equal(url.searchParams.get("part"), "0");
    return Response.json({ chapter: chapter.id, revision: book.revision, part: 2, parts: chapter.parts, html: "<p>原位置</p>", relocated: true });
  });
  assert.deepEqual(result, { status: "ready", html: "<p>原位置</p>", part: 2, relocated: true });
});

test("the initial request restores only the fragment containing a later bookmark", async () => {
  const requests = [];
  const position = { block: "previous-bookmark", offset: 14 };
  const result = await readSiteBookPart(origin, cookie, id, book.revision, chapter, position, async (url, init) => {
    assert.equal(init.cache, "no-store");
    assert.match(init.headers.get("cookie"), /sansphase_reader_session=reader.session/);
    requests.push(Object.fromEntries(url.searchParams));
    return Response.json({ chapter: chapter.id, revision: book.revision, part: 2, parts: chapter.parts,
      html: "<p>章节片段 3</p>", relocated: true });
  });
  assert.deepEqual(requests, [{
    view: "book-part", kind: "resource-center", id, chapter: chapter.id, part: "0", block: "previous-bookmark", offset: "14",
  }]);
  assert.deepEqual(result, { status: "ready", html: "<p>章节片段 3</p>", part: 2, relocated: true });
});

test("a later browser fragment uses a single private request and honors access or edition changes", async (t) => {
  const signal = new AbortController().signal;
  const expected = { chapter: chapter.id, revision: book.revision, part: 2, parts: chapter.parts, html: "<p>章节片段 3</p>" };
  const responses = [
    Response.json(expected),
    Response.json({ ...expected, revision: "changed" }),
    new Response(null, { status: 401 }),
    Response.json({ code: "VIP_REQUIRED" }, { status: 403 }),
  ];
  const request = t.mock.method(globalThis, "fetch", async (path, options) => {
    const url = new URL(path, origin);
    assert.equal(url.pathname, "/api/content");
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      view: "book-part", kind: "resource-center", id, chapter: chapter.id, part: "2",
    });
    assert.deepEqual(options, { credentials: "same-origin", cache: "no-store", redirect: "error", signal });
    assert.ok(responses.length, "no automatic request beyond the selected fragment");
    return responses.shift();
  });
  const read = () => readBrowserBookPart(id, book.revision, chapter, 2, signal);
  assert.deepEqual(await read(), { status: "ready", html: expected.html, part: 2, relocated: false });
  assert.deepEqual(await read(), { status: "changed" });
  assert.deepEqual(await read(), { status: "sign-in" });
  assert.deepEqual(await read(), { status: "vip-required" });
  assert.deepEqual(await readBrowserBookPart(id, book.revision, chapter, 3, signal), { status: "changed" });
  assert.equal(request.mock.callCount(), 4);
});
