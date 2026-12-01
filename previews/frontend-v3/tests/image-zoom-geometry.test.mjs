import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === "./utils" ? "./utils.ts" : specifier, context);
  },
});
const { fitImageBox, zoomImageBox } = await import("../src/lib/image-zoom-geometry.ts");
hook.deregister();

test("the fitted original stays centered and accessible on a small screen", () => {
  const available = { width: 366, height: 644 };
  const fit = fitImageBox(available, 2, 1200);
  assert.deepEqual(fit, { width: 366, height: 183 });
  assert.deepEqual(zoomImageBox({ width: 390, height: 780 }, available, fit, 1, { x: 24, y: 40 }), {
    left: 12, top: 298.5, width: 366, height: 183,
  });
});

test("zoomed panning reaches both image edges and stops at the frame", () => {
  const area = { width: 390, height: 780 };
  const available = { width: 366, height: 644 };
  const fit = fitImageBox(available, 2, 1200);
  const start = zoomImageBox(area, available, fit, 4, { x: 10000, y: 10000 });
  const end = zoomImageBox(area, available, fit, 4, { x: -10000, y: -10000 });
  assert.deepEqual(start, { left: 12, top: 68, width: 1464, height: 732 });
  assert.equal(end.left + end.width, 378);
  assert.equal(end.top + end.height, 712);
});

test("a small original does not upscale until its viewer is zoomed", () => {
  assert.deepEqual(fitImageBox({ width: 1200, height: 720 }, 2, 320), { width: 320, height: 160 });
});
