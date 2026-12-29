import test from "node:test";
import assert from "node:assert/strict";
import {
  initialState,
  setBlocked,
  applyMove,
  enroll,
  moveRequest,
  readingAccess,
  setPublication,
  createSchool,
  changeCode,
} from "../src/admin-console/schools/model.ts";

test("school links bind only new registrations and stop accepting signups after rotation or suspension", () => {
  const s = initialState(),
    a = s.schools[0],
    old = a.code;
  const uid = enroll(s, old, "新同学");
  const u = s.students.find((x) => x.uid === uid)!;
  assert.equal(u.schoolId, a.id);
  changeCode(a);
  assert.throws(() => enroll(s, old, "旧链接"));
  a.enabled = false;
  assert.throws(() => enroll(s, a.code, "已停用"));
  assert.equal(u.schoolId, a.id);
  assert.throws(() => createSchool(s, "   " + a.name + "  "));
});

test("school denial overrides individual VIP, page rules and institution-wide free reading are independent", () => {
  const s = initialState(),
    a = s.schools[0],
    u = s.students[0],
    book = s.items.find((x) => x.kind === "book" && x.vip)!,
    guide = s.items.find((x) => x.kind === "guide")!;
  a.free = false;
  assert.equal(readingAccess(s, u, book), "trial");
  a.free = true;
  assert.equal(readingAccess(s, u, book), "read");
  assert.equal(u.vip, false);
  assert.equal(readingAccess(s, u, guide), "hidden");
  u.vip = true;
  a.pages = ["resources"];
  assert.equal(readingAccess(s, u, book), "hidden");
  a.pages = [];
  setBlocked(s, a.id, book.id, true);
  assert.equal(readingAccess(s, u, book), "hidden");
  assert.equal(readingAccess(s, { ...u, schoolId: null }, book), "read");
});
test("unconfigured publishing blocks all schools, explicit exclusions affect checked schools only", () => {
  const s = initialState(),
    u = s.students[0],
    a = s.schools[0],
    b = s.schools[1];
  const post = { id: "entry-test", title: "新文章", kind: "article" as const, vip: false };
  setPublication(s, post, null);
  const published = () => s.items.find((x) => x.id === post.id)!;
  const c = createSchool(s, "新大学");
  assert.equal(readingAccess(s, { ...u, schoolId: c.id }, published()), "hidden");
  setBlocked(s, a.id, post.id, false);
  assert.equal(readingAccess(s, u, published()), "read");
  assert.equal(readingAccess(s, { ...u, schoolId: b.id }, published()), "hidden");
  setPublication(s, post, [a.id]);
  assert.equal(readingAccess(s, u, published()), "hidden");
  const d = createSchool(s, "第四所大学");
  assert.equal(readingAccess(s, { ...u, schoolId: d.id }, published()), "read");
  assert.equal(s.items.filter((x) => x.id === post.id).length, 1);
});
test("transfers keep a single school and require a unique pending request, including withdrawal", () => {
  const s = initialState(),
    u = s.students[0],
    a = s.schools[0],
    b = s.schools[1];
  moveRequest(s, u.uid, b.id);
  assert.equal(u.schoolId, a.id);
  assert.throws(() => moveRequest(s, u.uid, b.id));
  const id = s.requests[0].id;
  applyMove(s, id, false);
  assert.equal(u.schoolId, a.id);
  assert.throws(() => applyMove(s, id, true));
  moveRequest(s, u.uid, b.id);
  applyMove(s, s.requests[0].id, true);
  assert.equal(u.schoolId, b.id);
  moveRequest(s, u.uid, null);
  applyMove(s, s.requests[0].id, true);
  assert.equal(u.schoolId, null);
});
