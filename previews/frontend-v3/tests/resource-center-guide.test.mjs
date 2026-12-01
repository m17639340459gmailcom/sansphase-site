import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import { githubGuidePath, githubGuideSlug } from "../src/lib/resource-center-guide.ts";
import { sansphaseLinks } from "../src/data/sansphase.ts";
import { blogSearchMatcher } from "../src/lib/blog-query.ts";

const source = (path) => new URL(`../src/${path}`, import.meta.url);

test("V3 removes the learning routes and exposes one resource center navigation entry", async () => {
  assert.equal(sansphaseLinks.resources, "/resources");
  for (const route of ["page.tsx", "[slug]/page.tsx"]) {
    await assert.rejects(access(source(`app/[locale]/(site)/learning/${route}`)), { code: "ENOENT" });
  }
  const navigation = await readFile(source("data/nav.ts"), "utf8");
  assert.doesNotMatch(navigation, /key:\s*"learning"|\/learning/);
  assert.match(navigation, /key:\s*"resources",\s*href:\s*sansphaseLinks\.resources/);
});

test("the resource center places one searchable guide beside the bookshelf controls", async () => {
  const [shelf, detail] = await Promise.all(["page.tsx", "articles/[slug]/page.tsx"].map(
    (route) => readFile(source(`app/[locale]/(site)/resources/${route}`), "utf8"),
  ));
  assert.equal(githubGuidePath, `/resources/articles/${githubGuideSlug}`);
  assert.equal((shelf.match(/id="resource-shelf"/g) ?? []).length, 1);
  assert.match(shelf, /<BlogExplorer\b[^>]*kind="resources"[^>]*guide=\{guide\}/);
  assert.match(shelf, /href: githubGuidePath/);
  assert.doesNotMatch(shelf, /resource-articles|<ConnectedCatalog\b|MaterialsDirectory|search\.tab/);
  assert.match(detail, /<ConnectedCatalogEntry[^>]+kind="resources"[\s\S]*?slug !== githubGuideSlug\) notFound\(\)/);
});

test("the resource guide matches either language and full-width GitHub input", () => {
  const guide = {
    title: "GitHub 小白入门指南",
    description: "用配图讲解软件下载、Skill 安装、创建仓库和个人主页美化。",
    tags: [],
    searchTerms: ["GitHub for beginners: downloads, Skill setup, repositories, and profiles"],
  };
  for (const search of ["", "  ＧＩＴＨＵＢ ", "创建仓库", "GitHub for beginners"]) {
    assert.equal(blogSearchMatcher(search)(guide), true, search);
  }
  assert.equal(blogSearchMatcher("不相关内容")(guide), false);
});
