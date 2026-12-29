import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { evaluateInWebGLBrowser } from "./helpers/webgl-browser.mjs";

test(
  "V3 school controls read real-shaped responses, preserve exclusions and never edit an unavailable catalog",
  { skip: process.env.ADMIN_CONSOLE_BROWSER !== "1", timeout: 60000 },
  async () => {
    const bundle = await build({
      stdin: {
        resolveDir: process.cwd(),
        loader: "tsx",
        contents: `
          import {createRoot} from "react-dom/client";
          import {createMemoryRouter,RouterProvider} from "react-router-dom";
          import {CoreAdminContext,memoryStore} from "react-admin";
          import Management from "./src/admin-console/schools/index.tsx";
          import {createAdminConsoleDataProvider} from "./src/admin-console/data-provider.ts";
          const element=<CoreAdminContext store={memoryStore()} dataProvider={createAdminConsoleDataProvider()}>
            <Management />
          </CoreAdminContext>;
          const router=createMemoryRouter([{path:"/schools/*",element}],{initialEntries:["/schools/a/settings"]});
          createRoot(document.querySelector("main")).render(<RouterProvider router={router} />);
        `,
      },
      bundle: true,
      write: false,
      platform: "browser",
      target: "es2022",
      format: "iife",
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"production"', __SANSPHASE_ADMIN_PREVIEW__: "false" },
    });
    async function inspect(code) {
      const school = {
        id: "a",
        name: "测试大学",
        code: "first",
        enabled: true,
        free: false,
        pages: [],
        community: ["product:older"],
      };
      const state = {
        revision: 7,
        schools: [school],
        students: [],
        requests: [{ id: "r", uid: "123456", from: "a", to: null, date: "2026-01-01", status: "pending" }],
        items: [
          { id: "i1", title: "待分配", kind: "article", vip: false, blocked: null },
          { id: "i2", title: "已屏蔽", kind: "book", vip: true, blocked: ["a"] },
        ],
      };
      const writes = [],
        errors = [];
      window.addEventListener("error", (e) => errors.push(e.message));
      let catalogReady = false;
      window.fetch = async (path, init) => {
        if (path === "/api/author/schools/community")
          return catalogReady
            ? Response.json({
                boards: [{ id: "campus-test", zh: "校区讨论" }],
                shopTypes: [{ id: "digital", name: "数字商品" }],
                groups: [],
                items: [{ id: "item", name: "课件", cat: "digital" }],
              })
            : Response.json({ error: "社区目录暂不可用" }, { status: 503 });
        if (path !== "/api/author/schools") throw Error("unexpected request");
        if (init.method === "POST") {
          const action = JSON.parse(init.body);
          writes.push(action);
          state.revision++;
          if (action.rotate) school.code = "second";
          if (action.free) school.free = true;
          if (action.action === "policy") state.items[0].blocked = [];
          if (action.action === "community") school.community = action.blocks;
          if (action.action === "review") state.requests[0].status = "approved";
        }
        return Response.json(state);
      };
      document.body.innerHTML = "<main></main>";
      (0, eval)(code);
      const button = (name) =>
        [...document.querySelectorAll("button,a")].find((b) => b.textContent.trim() === name);
      const input = (name) => document.querySelector('input[aria-label="' + name + '"]');
      const option = (name) =>
        [...document.querySelectorAll("label")]
          .find((l) => l.textContent.trim() === name)
          ?.querySelector("input");
      const wait = async (check) => {
        for (let i = 0; i < 160; i++) {
          const result = check();
          if (result) return result;
          await new Promise((r) => setTimeout(r, 20));
        }
        throw Error(String(check) + " " + errors.join() + " " + document.body.textContent.slice(0, 200));
      };
      const click = async (name) =>
        (await wait(() => button(name) && !button(name).disabled && button(name))).click();
      await wait(() => input("学校专属链接")?.value.endsWith("/account?mode=register&school=first"));
      input("学校免费阅读").click();
      await wait(() => input("学校免费阅读").checked && !input("学校免费阅读").disabled);
      await click("重新生成链接");
      await click("确认更换");
      await wait(() => input("学校专属链接")?.value.endsWith("school=second"));
      await click("内容权限");
      (await wait(() => input("屏蔽待分配"))).click();
      await click("保存权限");
      await wait(() => writes.length === 3 && !input("屏蔽待分配").disabled && button("保存权限")?.disabled);
      await click("社区权限");
      await wait(() => document.body.textContent.includes("社区目录暂不可用"));
      const protectedOnFailure = !button("保存权限") && !option("屏蔽整个商店");
      catalogReady = true;
      await click("重新读取");
      (await wait(() => option("校区讨论"))).click();
      option("数字商品").click();
      await wait(() => option("课件")?.disabled && option("课件")?.checked);
      await click("保存权限");
      await wait(() => writes.length === 4 && !option("校区讨论").disabled && button("保存权限")?.disabled);
      await click("申请管理 · 1");
      await click("通过申请");
      await wait(() => document.body.textContent.includes("已通过"));
      return { errors, writes, protectedOnFailure };
    }
    const result = await evaluateInWebGLBrowser(
      process.env.TEST_BROWSER_PATH || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
      `(${inspect.toString()})(${JSON.stringify(bundle.outputFiles[0].text)})`,
    );
    assert.deepEqual(result, {
      errors: [],
      protectedOnFailure: true,
      writes: [
        { action: "settings", schoolId: "a", revision: 7, free: true },
        { action: "settings", schoolId: "a", revision: 8, rotate: true },
        { action: "policy", schoolId: "a", revision: 9, pages: [], blocked: ["i2"] },
        {
          action: "community",
          schoolId: "a",
          revision: 10,
          blocks: ["product:older", "board:campus-test", "category:digital"],
        },
        { action: "review", requestId: "r", revision: 11, approve: true },
      ],
    });
  },
);
