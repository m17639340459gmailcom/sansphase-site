import assert from "node:assert/strict";
import test from "node:test";
import { parseReadingSampleBlocks, readingSampleDirectory } from "../src/lib/reading-sample.ts";

test("the sample is available only in a deliberately configured development process", () => {
  const SANSPHASE_V3_READING_SAMPLE_DIR = "D:/local-manuscript";
  assert.equal(readingSampleDirectory({ NODE_ENV: "production", SANSPHASE_V3_READING_SAMPLE_DIR }), null);
  assert.equal(readingSampleDirectory({ NODE_ENV: "development" }), null);
  assert.equal(readingSampleDirectory({ NODE_ENV: "development", SANSPHASE_V3_READING_SAMPLE_DIR }), SANSPHASE_V3_READING_SAMPLE_DIR);
});

test("the manuscript retains heading order and binds each known image to its caption", () => {
  const blocks = parseReadingSampleBlocks([
    "<p>引言</p><h2>第一节</h2><h3>在这一节</h3>",
    "<p>【插图 CH-13-F01：示意】</p><p><em>图 CH-13-F01｜原有说明</em></p>",
    "<p>后续<strong>重点</strong></p>",
  ].join(""));
  assert.deepEqual(blocks.map(({ id, heading, image, caption }) => ({ id, heading, image, caption })), [
    { id: "sample-1", heading: undefined, image: undefined, caption: undefined },
    { id: "sample-2", heading: { level: 2, title: "第一节" }, image: undefined, caption: undefined },
    { id: "sample-3", heading: { level: 3, title: "在这一节" }, image: undefined, caption: undefined },
    { id: "sample-4", heading: undefined, image: "CH-13-F01", caption: "图 CH-13-F01｜原有说明" },
    { id: "sample-5", heading: undefined, image: undefined, caption: undefined },
  ]);
  assert.equal(blocks.at(-1).html, "<p>后续<strong>重点</strong></p>");
});

test("the local renderer strips active tags and attributes from manuscript HTML", () => {
  const blocks = parseReadingSampleBlocks('<script>alert(1)</script><p onclick="alert(1)">说明<a href="javascript:alert(1)">示例</a><img src="https://example.com/test"></p>');
  assert.deepEqual(blocks.map(({ html }) => html), ["<p>说明示例</p>"]);
});
