import test from "node:test";
import assert from "node:assert/strict";
import {
  initialState,
  createSchool,
  moveRequest,
  applyMove,
  readingAccess,
} from "../src/admin-console/schools/model.ts";
import {
  communityViewFor,
  communityPreview,
  setCommunityBlocks,
} from "../src/admin-console/schools/community.ts";

test("existing and new schools have no community restrictions, free reading never gives tea room access", () => {
  const s = initialState();
  const user = s.students[0];
  const ordinary = communityViewFor(s, { ...user, schoolId: null });
  assert.equal(
    ordinary.boards.some((b) => b.id === "vip"),
    false,
  );
  assert.deepEqual(communityViewFor(s, user), ordinary);
  assert.deepEqual(communityViewFor(s, { ...user, schoolId: createSchool(s, "新学校").id }), ordinary);
  assert.deepEqual(ordinary.shop?.items, communityPreview.items);
  assert.deepEqual(ordinary.shop?.categories.map((c) => c.name).slice(0, 4), [
    "装扮",
    "道具卡",
    "数字商品",
    "实物",
  ]);
  assert.ok(communityViewFor(s, { ...user, vip: true }).boards.some((b) => b.id === "vip"));
});

test("华水校园 follows the same per-school rules as any public board", () => {
  const state = initialState();
  const student = state.students[0];
  const hasCampus = (schoolId: string | null) =>
    communityViewFor(state, { ...student, schoolId }).boards.some(
      (b) => b.id === "campus-ncwu" && b.zh === "华水校园",
    );
  assert.ok(hasCampus(null) && hasCampus("ncwu") && hasCampus(state.schools[1].id));
  setCommunityBlocks(state, "ncwu", ["board:campus-ncwu"]);
  assert.equal(hasCampus("ncwu"), false);
  assert.ok(hasCampus(null) && hasCampus(state.schools[1].id));
});

test("shop exclusions remove items from all and cross-listed groups, without affecting unrelated products", () => {
  const s = initialState();
  const a = s.schools[0],
    u = s.students[0];
  const sample = communityPreview.items.find((x) => x.category)!;
  assert.ok(sample?.category);
  for (const category of [sample.category, sample.cat]) {
    setCommunityBlocks(s, a.id, [`category:${category}`]);
    const shop = communityViewFor(s, u).shop!;
    assert.ok(shop.items.length > 0);
    assert.ok(!shop.categories.some((x) => x.id === category));
    assert.ok(!shop.items.some((x) => x.id === sample.id || x.cat === category || x.category === category));
    assert.deepEqual(communityViewFor(s, s.students.at(-1)!).shop?.items, communityPreview.items);
  }
});

test("a single product exclusion leaves its category, siblings, and other schools unchanged", () => {
  const s = initialState(),
    school = s.schools[0],
    student = s.students[0];
  const before = communityViewFor(s, student).shop!;
  const card = before.items.find((item) => item.name === "GPT 月卡")!;
  assert.ok(card.category && before.items.some((item) => item.cat === card.cat && item.id !== card.id));
  setCommunityBlocks(s, school.id, [`product:${card.id}`]);
  const after = communityViewFor(s, { ...student, vip: true }).shop!;
  assert.deepEqual(after.categories, before.categories);
  assert.deepEqual(
    after.items,
    before.items.filter((item) => item.id !== card.id),
  );
  assert.deepEqual(communityViewFor(s, s.students.at(-1)!).shop, before);
  assert.deepEqual(communityViewFor(s, { ...student, schoolId: null }).shop, before);
  setCommunityBlocks(s, school.id, []);
  assert.deepEqual(communityViewFor(s, student).shop, before);
});

test("restoring a shop, category or custom group keeps independently blocked products hidden", () => {
  const s = initialState(),
    school = s.schools[0],
    student = s.students[0];
  const shop = () => communityViewFor(s, student).shop;
  const card = shop()!.items.find((item) => item.category)!;
  for (const parent of ["shop", `category:${card.cat}`, `category:${card.category}`] as const) {
    setCommunityBlocks(s, school.id, [parent, `product:${card.id}`]);
    assert.ok(!shop()?.items.some((item) => item.id === card.id));
    setCommunityBlocks(
      s,
      school.id,
      school.community!.filter((key) => key !== parent),
    );
    assert.deepEqual(
      shop()?.items,
      communityPreview.items.filter((item) => item.id !== card.id),
    );
  }
});

test("whole shop overrides but retains individual exclusions, VIP and main site settings are independent", () => {
  const s = initialState(),
    a = s.schools[0];
  const vip = s.students.find((x) => x.vip)!;
  setCommunityBlocks(s, a.id, ["shop", "category:card", "board:vip", "board:tools"]);
  const view = communityViewFor(s, vip);
  assert.equal(view.shop, null);
  assert.ok(!view.boards.some((b) => ["vip", "tools"].includes(b.id)));
  assert.ok(view.boards.some((b) => b.id === "qa"));
  assert.equal(
    readingAccess(
      s,
      vip,
      s.items.find((i) => i.id === "github")!,
    ),
    "hidden",
  );
  setCommunityBlocks(
    s,
    a.id,
    a.community!.filter((key) => key !== "shop"),
  );
  const restored = communityViewFor(s, vip).shop!;
  assert.ok(restored.items.length && !restored.items.some((x) => x.cat === "card"));
  setCommunityBlocks(s, a.id, []);
  assert.deepEqual(communityViewFor(s, vip).shop?.items, communityPreview.items);
});

test("community policy follows the current school after approval and does not change account status", () => {
  const s = initialState(),
    user = s.students[1];
  setCommunityBlocks(s, s.schools[0].id, ["shop"]);
  moveRequest(s, user.uid, s.schools[1].id);
  assert.equal(communityViewFor(s, user).shop, null);
  applyMove(s, s.requests[0].id, true);
  assert.ok(communityViewFor(s, user).shop);
  assert.equal(user.vip, false);
});
