import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import { githubGuidePath, githubGuideSlug } from "../src/lib/resource-center-guide.ts";
import { sansphaseLinks } from "../src/data/sansphase.ts";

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

test("the resource center links to the guide from the header above the original book shelf", async () => {
  const [shelf, detail] = await Promise.all(["page.tsx", "articles/[slug]/page.tsx"].map(
    (route) => readFile(source(`app/[locale]/(site)/resources/${route}`), "utf8"),
  ));
  assert.equal(githubGuidePath, `/resources/articles/${githubGuideSlug}`);
  assert.equal((shelf.match(/id="resource-shelf"/g) ?? []).length, 1);
  assert.match(shelf, /<BlogExplorer\b[^>]*kind="resources"/);
  assert.match(shelf, /<PageHeader\b[\s\S]*?<Link\b[^>]*href=\{githubGuidePath\}[^>]*>[\s\S]*?t\("guideTitle"\)[\s\S]*?<\/PageHeader>[\s\S]*?id="resource-shelf"/);
  assert.doesNotMatch(shelf, /resource-articles|<ConnectedCatalog\b|MaterialsDirectory|search\.tab/);
  assert.match(detail, /<ConnectedCatalogEntry[^>]+kind="resources"[\s\S]*?slug !== githubGuideSlug\) notFound\(\)/);
});
