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

test("the resource center uses its normal results for the guide and retains the article route", async () => {
  const [shelf, detail] = await Promise.all(["page.tsx", "articles/[slug]/page.tsx"].map(
    (route) => readFile(source(`app/[locale]/(site)/resources/${route}`), "utf8"),
  ));
  assert.equal(githubGuidePath, `/resources/articles/${githubGuideSlug}`);
  assert.equal((shelf.match(/id="resource-shelf"/g) ?? []).length, 1);
  assert.match(shelf, /<BlogExplorer\b[^>]*kind="resources"/);
  assert.doesNotMatch(shelf, /\bguide=\{|ResourceGuideLink|resource-articles|<ConnectedCatalog\b|MaterialsDirectory|search\.tab/);
  assert.match(detail, /<ConnectedCatalogEntry[^>]+kind="resources"[\s\S]*?slug !== githubGuideSlug\) notFound\(\)/);
});

test("the resource guide matches its managed metadata, conventional names in either language, and full-width input", () => {
  const guide = {
    title: "版本发布工具入门",
    description: "用配图讲解软件下载、Skill 安装和个人主页美化。",
    tags: ["教程"],
    searchTerms: ["GitHub 小白入门指南：创建仓库", "GitHub for beginners: downloads, Skill setup, repositories, and profiles"],
  };
  for (const search of ["", "github", "  ＧＩＴＨＵＢ ", "创建仓库", "GitHub for beginners", "GitHub 教程", "版本发布工具", "主页美化"]) {
    assert.equal(blogSearchMatcher(search)(guide), true, search);
  }
  assert.equal(blogSearchMatcher("不相关内容")(guide), false);
});
