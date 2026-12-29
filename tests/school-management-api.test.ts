import { test } from "node:test";
import assert from "node:assert/strict";
import { createSchoolApi, blockedItems, type SchoolAction } from "../src/admin-console/schools/api.ts";
import { initialState } from "../src/admin-console/schools/model.ts";

test("school reads, settings, reviews and full policies use the author session and the displayed revision", async () => {
  const state = { ...initialState(), revision: 7 };
  const catalog = {
    boards: [{ id: "actual", zh: "测试校区" }],
    shopTypes: [{ id: "digital", name: "数字商品" }],
    groups: [],
    items: [{ id: "file", name: "工具", cat: "digital" }],
  };
  const writes: unknown[] = [];
  const api = createSchoolApi(async (path, init) => {
    assert.equal(init?.credentials, "same-origin");
    assert.equal(init?.cache, "no-store");
    assert.equal(init?.redirect, "error");
    if (path === "/api/author/schools/community") {
      assert.equal(init?.method, "GET");
      return Response.json(catalog);
    }
    assert.equal(path, "/api/author/schools");
    if (init?.method === "POST") {
      assert.equal(new Headers(init.headers).get("X-Author-Request"), "1");
      writes.push(JSON.parse(String(init.body)));
      state.revision++;
    }
    return Response.json(state);
  });
  const read = await api.load();
  assert.deepEqual(read, state);
  assert.deepEqual(await api.community(), catalog);
  const schoolId = "ncwu";
  const blocked = blockedItems(read.items, schoolId, { book1: true });
  assert.ok(blocked.includes("github"), "other blocked items survive edits to a filtered row");
  assert.ok(blocked.includes("book1"));
  assert.ok(blocked.includes(read.items.find((x) => x.blocked === null)!.id));
  const actions: SchoolAction[] = [
    { action: "create", name: "测试大学" },
    { action: "settings", schoolId, enabled: false },
    { action: "settings", schoolId, free: true },
    { action: "settings", schoolId, rotate: true },
    { action: "policy", schoolId, pages: ["resources"], blocked },
    { action: "community", schoolId, blocks: ["shop", "product:file", "board:actual"] },
    { action: "review", requestId: "example-request", approve: false },
  ];
  let current = read;
  for (const action of actions) current = await api.save(current.revision, action);
  assert.equal(current.revision, 7 + actions.length);
  assert.deepEqual(
    writes,
    actions.map((action, index) => ({ ...action, revision: 7 + index })),
  );
});

test("failed or incomplete responses never turn into editable sample data or successful mutations", async () => {
  const failed = createSchoolApi(async () => Response.json({ error: "学校配置已变化" }, { status: 409 }));
  await assert.rejects(failed.save(4, { action: "create", name: "测试大学" }), /学校配置已变化/);
  const incomplete = createSchoolApi(async () => Response.json({ boards: [], schools: [] }));
  await assert.rejects(incomplete.community());
  await assert.rejects(incomplete.load());
  const broken = createSchoolApi(async () =>
    Response.json({ ...initialState(), revision: 2, items: [{ id: "incomplete" }] }),
  );
  await assert.rejects(broken.load());
});
