import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { build } from "esbuild";
import { JSDOM } from "jsdom";

for (const preview of [true, false])
  test(
    preview
      ? "the embedded editor confirms excluded schools only when publishing and records a successful preview save once"
      : "the live editor requires an explicit range and publishes exclusions and revision in one author request",
    async (t) => {
      const ui = await build({
        stdin: {
          contents: `
        import { mountEmbeddedAuthorWorkspace } from "./src/author-entry.mjs";
        import { confirmPublication } from "./src/admin-console/schools/publish.tsx";
        import { createRoot } from "react-dom/client";
        const modal = createRoot(document.querySelector("#prompt"));
        export const editor = mountEmbeddedAuthorWorkspace(document.querySelector("main"), "articles", undefined,
          (target, signal) => confirmPublication(target, signal, node => modal.render(node)));
      `,
          resolveDir: process.cwd(),
        },
        bundle: true,
        write: false,
        format: "iife",
        globalName: "AuthorFixture",
        platform: "browser",
        target: "es2022",
        jsx: "automatic",
        loader: { ".css": "empty" },
        define: {
          "process.env.NODE_ENV": '"production"',
          __SANSPHASE_ADMIN_REDESIGN__: "true",
          __SANSPHASE_ADMIN_PREVIEW__: String(preview),
        },
        plugins: !preview
          ? []
          : [
              {
                name: "mock-school-store",
                setup(builder) {
                  builder.onResolve({ filter: /^\.\/store\.ts$/ }, ({ importer }) =>
                    importer.endsWith("publish.tsx") ? { path: "store", namespace: "test" } : undefined,
                  );
                  builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({
                    contents: `
          const items = [{id:"demo-old",kind:"article",title:"旧标题",blocked:null}];
          export const getState = () => ({ schools: [{id:"a",name:"甲校",pages:[]},{id:"b",name:"乙校",pages:[]}],items });
          export const publishEntry = (item,blocked) => {
            items.push({...item,blocked});
            window.record(item,blocked);
          };
        `,
                  }));
                },
              },
            ],
        logLevel: "silent",
      });
      const dom = new JSDOM('<main></main><div id="prompt"></div>', {
        url: "http://127.0.0.1:4251/admin-console/",
        runScripts: "outside-only",
        pretendToBeVisual: true,
      });
      const w = dom.window,
        doc = w.document;
      t.after(() => {
        w.AuthorFixture?.editor.dispose();
        w.close();
      });
      w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
      const record = { id: "saved", title: "旧标题", slug: "test", status: "published", body: "<p>演示</p>" };
      const writes = [],
        scopes = [];
      w.record = (item, blocked) => scopes.push(structuredClone({ item, blocked }));
      let fail = false,
        offline = false,
        revision = 10,
        blocked = null;
      const requests = [];
      w.fetch = async (path, options) => {
        if (path === "/api/author/schools") {
          assert.equal(preview, false);
          assert.equal(options.method, "GET");
          if (offline) return Response.json({ error: "学校列表读取失败" }, { status: 503 });
          return Response.json({
            revision: ++revision,
            schools: ["a", "b"].map((id) => ({
              id,
              name: id + "校",
              code: id,
              enabled: true,
              free: false,
              pages: [],
            })),
            students: [],
            requests: [],
            items: [
              { id: "demo-old", kind: "article", title: "旧标题", blocked: [], vip: false },
              { id: "saved", kind: "article", title: "旧标题", blocked, vip: false },
            ],
          });
        }
        if (path.endsWith("/session")) return Response.json({ name: "作者" });
        if (path.endsWith("/articles") && options.method === "GET") return Response.json([record]);
        if (options.method === "GET") return Response.json(record);
        const values = JSON.parse(options.body);
        requests.push({ path, method: options.method, values });
        writes.push(values.action);
        if (fail) return Response.json({ error: "失败" }, { status: 400 });
        if (!preview && values.action === "publish") blocked = values.schoolBlocks;
        return Response.json({ ...record, ...values });
      };
      const get = (selector) => doc.querySelector(selector);
      async function waitFor(selector) {
        for (let i = 0; i < 100; i++) {
          if (get(selector)) return get(selector);
          await sleep(15);
        }
        assert.fail(selector + ": " + doc.body.textContent.slice(-300));
      }
      w.eval(ui.outputFiles[0].text);
      (await waitFor("[data-edit]")).click();
      const publish = "[data-publish]:enabled";
      (await waitFor("[data-save]:enabled")).click();
      const title = get('[name="title"]');
      title.value = "修改标题";
      const open = async () => {
        (await waitFor(publish)).click();
        await waitFor("[role=dialog] input");
        return Array.from(doc.querySelectorAll("[role=dialog] input[type=checkbox]"));
      };
      const button = (text) =>
        Array.from(doc.querySelectorAll("[role=dialog] button")).find((b) => b.textContent.includes(text));
      if (!preview) {
        offline = true;
        (await waitFor(publish)).click();
        await waitFor(".author-feedback.is-error");
        assert.deepEqual(writes, ["draft"]);
        offline = false;
      }
      const defaults = await open();
      assert.deepEqual(
        defaults.map((input) => input.checked),
        [true, true],
      );
      if (!preview) assert.equal(button("确认发布").disabled, true);
      button("取消").click();
      await waitFor(publish);
      assert.deepEqual(writes, ["draft"]);
      assert.deepEqual(scopes, []);
      fail = true;
      (await open())[0].click();
      button("确认发布").click();
      await waitFor(publish);
      assert.deepEqual(scopes, []);
      fail = false;
      const inputs = await open();
      for (const input of inputs) if (input.checked) input.click();
      button("确认发布").click();
      await waitFor("[data-edit]");
      assert.deepEqual(writes, ["draft", "publish", "publish"]);
      if (preview)
        assert.deepEqual(scopes, [
          {
            item: { id: "saved", previousId: "demo-old", title: "修改标题", kind: "article", vip: false },
            blocked: [],
          },
        ]);
      else {
        assert.equal("schoolBlocks" in requests[0].values, false);
        assert.equal("schoolRevision" in requests[0].values, false);
        assert.deepEqual(requests[1].values.schoolBlocks, ["b"]);
        assert.deepEqual(requests[2].values.schoolBlocks, []);
        assert.equal(requests[2].values.schoolRevision, revision);
        assert.equal(requests[2].path, "/api/author/content/articles/saved");
        assert.equal(requests[2].method, "PATCH");
      }
      get("[data-edit]").click();
      const next = await open();
      assert.deepEqual(
        next.map((input) => input.checked),
        [false, false],
        "match saved ID before name",
      );
      next[0].click();
      button("确认发布").click();
      await waitFor("[data-edit]");
      if (preview) assert.deepEqual(scopes[1].blocked, ["a"], "checked schools are excluded");
      else {
        assert.equal(requests.length, 4);
        assert.deepEqual(requests.at(-1).values.schoolBlocks, ["a"]);
        assert.equal(requests.at(-1).values.schoolRevision, revision);
        assert.deepEqual(scopes, []);
        assert.equal(w.localStorage.length, 0);
        get("[data-new]").click();
        (await waitFor('[name="title"]')).value = "新文章";
        get('[name="slug"]').value = "new-article";
        const fresh = await open();
        assert.deepEqual(
          fresh.map((input) => input.checked),
          [false, false],
        );
        assert.equal(button("确认发布").disabled, true, "a new item still requires an explicit decision");
        button("不额外屏蔽").click();
        await waitFor("[role=dialog] button.MuiButton-contained:enabled");
        button("确认发布").click();
        await waitFor("[data-edit]");
        assert.equal(requests.at(-1).method, "POST");
        assert.equal(requests.at(-1).path, "/api/author/content/articles");
        assert.deepEqual(requests.at(-1).values.schoolBlocks, []);
        assert.equal(requests.at(-1).values.schoolRevision, revision);
      }
    },
  );
