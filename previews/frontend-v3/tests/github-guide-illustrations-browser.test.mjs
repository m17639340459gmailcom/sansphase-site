import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";

const preview = process.env.SANSPHASE_V3_GUIDE_BROWSER_TEST_URL;
const browser = process.env.TEST_BROWSER_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const guide = "/resources/articles/github-beginners-complete-guide";
const figureIds = ["release-download-figure", "source-vs-installer-figure"];
const activeImage = "dialog[open] img";
const find = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
const control = (label) => `dialog[open] button[aria-label=${JSON.stringify(label)}]`;

const scenarios = [
  { device: "desktop", width: 1440, height: 900, prefix: "", theme: "light", themeToggle: "切换主题",
    zoomIn: "放大细节", zoomOut: "缩小", fit: "适应窗口", close: "关闭图片" },
  { device: "mobile", width: 390, height: 740, prefix: "/en", theme: "dark", themeToggle: "Toggle theme",
    zoomIn: "Zoom in", zoomOut: "Zoom out", fit: "Fit to window", close: "Close image" },
];

for (const { device, width, height, prefix, theme, themeToggle, zoomIn, zoomOut, fit, close } of scenarios) {
  test(`GitHub guide ${device} illustrations open fitted, zoom and return to reading`, { skip: !preview, timeout: 60_000 }, async () => {
    const mobile = device === "mobile";
    const path = prefix + guide;
    const { evaluateInWebGLBrowser } = await import("../../../tests/helpers/webgl-browser.mjs");
    await evaluateInWebGLBrowser(browser, "true", new URL(path, preview).href, async (socket) => {
      let requestId = 300;
      const pending = new Map();
      socket.addEventListener("message", ({ data }) => {
        const message = JSON.parse(data);
        const request = pending.get(message.id);
        if (!request) return;
        pending.delete(message.id);
        const error = message.error ?? message.result?.exceptionDetails;
        if (error) request.reject(new Error(JSON.stringify(error)));
        else request.resolve(message.result);
      });
      const send = (method, params) => new Promise((resolve, reject) => {
        pending.set(++requestId, { resolve, reject });
        socket.send(JSON.stringify({ id: requestId, method, params }));
      });
      const read = async (expression) => (await send("Runtime.evaluate", {
        expression, returnByValue: true, awaitPromise: true,
      })).result.value;
      const waitFor = async (expression, explanation) => {
        for (let step = 0; step < 60; step++) {
          if (await read(expression)) return;
          await delay(50);
        }
        assert.fail(explanation);
      };
      const click = async (selector) => {
        const pointAt = `(() => {
          const target = ${find(selector)};
          if (!target || target.disabled) return null;
          const { x, y, width, height } = target.getBoundingClientRect();
          const point = { x: x + width / 2, y: y + height / 2 };
          return target.contains(document.elementFromPoint(point.x, point.y)) ? point : null;
        })()`;
        await waitFor(pointAt, `${selector} must be visibly reachable`);
        const point = await read(pointAt);
        if (mobile) {
          await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
          await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          return;
        }
        await send("Input.dispatchMouseEvent", { ...point, type: "mousePressed", button: "left", clickCount: 1 });
        await send("Input.dispatchMouseEvent", { ...point, type: "mouseReleased", button: "left", clickCount: 1 });
      };
      const panImage = async (leftOfImage, beforePan) => {
        const start = { x: Math.round(width / 2), y: Math.round(height / 2) };
        const end = { x: start.x + 42, y: start.y };
        const dragging = `${find(activeImage)}.hasAttribute('data-dragging')`;
        assert.equal(await read(`document.elementFromPoint(${start.x}, ${start.y}) === ${find(activeImage)}`), true,
          "The center of the expanded image receives pointer input");
        if (mobile) {
          await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
        } else {
          await send("Input.dispatchMouseEvent", { ...start, type: "mouseMoved", button: "none", buttons: 0 });
          await send("Input.dispatchMouseEvent", { ...start, type: "mousePressed", button: "left", buttons: 1, clickCount: 1 });
        }
        await waitFor(dragging, "Pressing the image starts a drag");
        try {
          if (mobile) {
            await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [end] });
          } else {
            await send("Input.dispatchMouseEvent", { ...end, type: "mouseMoved", button: "left", buttons: 1 });
          }
          await waitFor(`${leftOfImage} > ${beforePan + 20}`, "Dragging right pans the zoomed image to the right");
        } finally {
          if (mobile) {
            await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          } else {
            await send("Input.dispatchMouseEvent", { ...end, type: "mouseReleased", button: "left", clickCount: 1 });
          }
        }
        await waitFor(`!${dragging}`, "Releasing the pointer ends the drag");
      };

      await send("Emulation.setDeviceMetricsOverride", { width, height, mobile, deviceScaleFactor: 1 });
      await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: mobile ? "reduce" : "no-preference" }] });
      if (mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true });

      assert.equal(await read("document.querySelectorAll('[data-guide-illustrations] figure').length"), 2,
        "The opt-in local preview contains exactly two numbered editorial figures");
      const themeReady = `document.documentElement.classList.contains(${JSON.stringify(theme)})`;
      if (!await read(themeReady)) {
        await read(`${find(`header button[aria-label=${JSON.stringify(themeToggle)}]`)}.click()`);
      }
      await waitFor(themeReady, `Expected ${theme} theme`);
      assert.equal(await read("document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1"), true);

      const widthOfImage = `${find(activeImage)}?.getBoundingClientRect().width`;
      for (const [index, id] of figureIds.entries()) {
        const trigger = `#${id} a[aria-haspopup="dialog"]`;
        const image = find(`${trigger} img`);
        const caption = await read(`${find(`#${id} figcaption`)}?.textContent.trim()`);
        assert.ok(caption, `${id} has a reading caption`);
        await read(`${find(trigger)}.scrollIntoView({ block: 'center', behavior: 'instant' })`);
        await waitFor(`${image}?.complete && ${image}.naturalWidth > 0 && ${image}.alt.length > 0`, `${id} image loads with descriptive alt text`);
        const before = await read(`(() => {
          ${find(trigger)}.focus({ preventScroll: true });
          return { scrollY, overflow: document.documentElement.style.overflow, alt: ${image}.alt };
        })()`);
        assert.ok(before.scrollY > 0, `Scroll preservation must be tested below the top for ${id}`);
        await click(trigger);
        await waitFor(`${find(activeImage)}?.complete && ${find(activeImage)}.naturalWidth > 0`, `${id} opens as a visible image dialog`);
        await waitFor(`!${find("dialog[open]")}.getAnimations({ subtree: true }).some(animation =>
          animation.pending || animation.playState === 'running')`, "The viewer opening motion has settled");

        const fitted = await read(`(() => {
          const picture = ${find(activeImage)};
          const { left, top, right, bottom, width, height } = picture.getBoundingClientRect();
          const toolbarTop = document.querySelector('dialog[open] [data-article-zoom-controls]').getBoundingClientRect().top;
          return { left, top, right, bottom, width, height, toolbarTop, alt: picture.alt };
        })()`);
        assert.equal(fitted.alt, before.alt);
        assert.ok(fitted.width > 0 && fitted.height > 0);
        assert.ok(fitted.left >= -1 && fitted.top >= -1 && fitted.right <= width + 1 && fitted.bottom <= height + 1, `${id} starts fully within the viewport`);
        assert.ok(fitted.bottom <= fitted.toolbarTop + 1, `${id} doesn't extend under the magnification toolbar`);
        assert.equal(await read(`document.activeElement === ${find(control(close))}`), true, "Modal moves focus to close control");

        await click(control(zoomIn));
        await waitFor(`${widthOfImage} > ${fitted.width + 2}`, "Zoom in enlarges the image past its fitted size");
        const enlarged = await read(widthOfImage);
        await click(control(zoomOut));
        await waitFor(`${widthOfImage} < ${enlarged - 2}`, "Zoom out reduces the enlarged image");
        await click(control(zoomIn));
        await waitFor(`${widthOfImage} > ${fitted.width + 2}`, "Zoom in enlarges the image before using fit");
        for (let step = 0; step < 3; step++) {
          const previousWidth = await read(widthOfImage);
          if (previousWidth >= width + 100) break;
          await click(control(zoomIn));
          await waitFor(`${widthOfImage} > ${previousWidth + 2}`, "The next magnification level has settled");
        }
        assert.ok(await read(widthOfImage) >= width + 100, "Pan is tested at a zoom level that extends beyond the viewport");
        const leftOfImage = `${find(activeImage)}?.getBoundingClientRect().left`;
        const beforePan = await read(leftOfImage);
        await panImage(leftOfImage, beforePan);
        await click(control(fit));
        await waitFor(`Math.abs(${widthOfImage} - ${fitted.width}) <= 2`, "Fit restores the initial image size");

        const escapeClose = index === 0 && !mobile;
        if (escapeClose) {
          const key = { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 };
          await send("Input.dispatchKeyEvent", { type: "keyDown", ...key });
          await send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
        } else {
          await click(control(close));
        }
        await waitFor(`!${find("dialog[open]")}`, "Closing the image dismisses the viewer");
        // Global Escape navigation can resolve after the viewer's close animation completes.
        if (escapeClose) await delay(750);
        assert.equal(await read("location.pathname"), path, "Dismissing the viewer must leave the reader on the article");
        assert.ok(Math.abs(await read("scrollY") - before.scrollY) <= 2, "Closing returns to the same reading position");
        assert.equal(await read("document.documentElement.style.overflow"), before.overflow, "Page scrolling is restored");
        assert.equal(await read(`document.activeElement === ${find(trigger)}`), true, "Closing restores focus to the original illustration");
      }
    });
  });
}
