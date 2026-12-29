import assert from "node:assert/strict";
import test from "node:test";
import { parseSchoolPages, schoolLinkVisible } from "../src/components/layout/school-navigation.ts";

test("restricted navigation handles every main area, legacy aliases, subpages and localized links", () => {
  const blocked = parseSchoolPages("works,software,resources,about,contact");
  for (const href of ["/projects", "/work/abc", "/en/projects/mine", "/software", "/zh/resources/articles/title",
    "/learning", "/about#blog", "/about?tag=two", "/blog/title", "/contact"]) {
    assert.equal(schoolLinkVisible(blocked, href), false, href);
  }
  for (const href of ["/", "/en", "/account", "/community", "/support", "/blogger"]) {
    assert.equal(schoolLinkVisible(blocked, href), true, href);
  }
});

test("ordinary readers and schools without restrictions retain all entries", () => {
  for (const value of [null, "", "unknown,community"]) {
    const blocked = parseSchoolPages(value);
    assert.equal(blocked.size, 0);
    assert.equal(schoolLinkVisible(blocked, "/projects"), true);
    assert.equal(schoolLinkVisible(blocked, "/blog"), true);
  }
  const one = parseSchoolPages("about, about");
  assert.equal(one.size, 1);
  assert.equal(schoolLinkVisible(one, "/resources"), true);
  assert.equal(schoolLinkVisible(one, "/blog"), false);
});
