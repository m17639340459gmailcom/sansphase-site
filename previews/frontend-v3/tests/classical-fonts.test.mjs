import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const resources = new URL("../src/components/resources/", import.meta.url);

test("classical originals load packaged WOFF2 faces before device fonts", () => {
  const css = readFileSync(new URL("classical-book-reader.css", resources), "utf8");
  assert.match(css, /\[data-classical-reader\] \[data-classical-original\]\s*\{[^}]*font-family:\s*"Sansphase Classical Serif",\s*"Sansphase Classical Rare",\s*var\(--classical-serif\)/s);

  for (const [family, filename, byteLimit] of [
    ["Sansphase Classical Serif", "classical-source-han-serif-bold.woff2", 1664 * 1024],
    ["Sansphase Classical Rare", "classical-jigmo-rare.woff2", 48 * 1024],
  ]) {
    const face = css.match(new RegExp(`@font-face\\s*\\{[^}]*font-family: "${family}";[^}]*`, "s"))?.[0];
    assert.ok(face?.includes(`url("./typefaces/${filename}")`), family);
    assert.match(face, /font-display:\s*swap;/);

    const binary = readFileSync(new URL(`typefaces/${filename}`, resources));
    assert.equal(binary.toString("ascii", 0, 4), "wOF2");
    assert.equal(binary.readUInt32BE(8), binary.length);
    assert.ok(binary.length < byteLimit, `${filename} is ${binary.length} bytes`);
  }
});
