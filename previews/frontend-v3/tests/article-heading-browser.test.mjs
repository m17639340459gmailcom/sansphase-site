import assert from "node:assert/strict";
import test from "node:test";

const preview = process.env.SANSPHASE_V3_BROWSER_TEST_URL;
const browser = process.env.TEST_BROWSER_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";

async function measure(path, viewport) {
  const { evaluateInWebGLBrowser } = await import("../../../tests/helpers/webgl-browser.mjs");
  return evaluateInWebGLBrowser(browser, `(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const heading = document.querySelector('main [data-article-heading]');
    if (!heading) return { found: false, documentTitle: document.title };
    const cover = heading.querySelector('[data-article-cover]');
    const image = cover?.matches('img') ? cover : cover?.querySelector('img');
    if (image) await image.decode();
    const title = heading.querySelector('h1');
    const rect = heading.getBoundingClientRect();
    const article = heading.closest('article');
    const body = article?.querySelector('[data-reading-root]');
    const reader = heading.closest('[data-article-reader]');
    const toc = article?.querySelector('.pfx-toc');
    const disclosure = article?.querySelector('.pfx-disclosure');
    const style = body && getComputedStyle(body);
    const section = body?.querySelector('h2');
    const imageSource = img => {
      const url = new URL(img.src, location.origin);
      return url.searchParams.get('url') ?? url.pathname;
    };
    const zoomLink = image?.closest('[aria-haspopup="dialog"]');
    let zoomWorked = false;
    if (zoomLink) {
      zoomLink.click();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const dialog = document.querySelector('dialog[open]');
      dialog?.querySelector('button')?.click();
      for (let i = 0; i < 80 && dialog?.open; i++) {
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      zoomWorked = Boolean(dialog && !dialog.open);
    }
    let bodyImageZooms = false;
    const bodyImage = body?.querySelector('[aria-haspopup="dialog"]');
    if (bodyImage) {
      await bodyImage.querySelector('img')?.decode();
      bodyImage.click();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const dialog = document.querySelector('dialog[open]');
      const controls = dialog?.querySelector('[data-article-zoom-controls]');
      controls?.querySelector('button:nth-of-type(2)')?.click();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      bodyImageZooms = Boolean(controls?.textContent.includes('150%'));
      dialog?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      for (let i = 0; i < 80 && dialog?.open; i++) {
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      bodyImageZooms &&= Boolean(dialog && !dialog.open && document.activeElement === bodyImage);
    }
    return {
      found: true,
      titles: heading.querySelectorAll('h1').length,
      title: title?.textContent.trim(),
      author: heading.querySelector('[data-article-author]')?.textContent.trim(),
      published: heading.querySelector('time')?.getAttribute('datetime'),
      duration: heading.querySelector('[data-article-duration]')?.textContent.trim() ?? null,
      context: heading.querySelector('[data-article-context]')?.textContent.trim() ?? null,
      bodyVisible: Boolean(body?.textContent.trim()),
      cover: image ? {
        source: imageSource(image),
        width: image.getBoundingClientRect().width,
        height: image.getBoundingClientRect().height,
        naturalWidth: image.naturalWidth,
        zoomWorked,
        copies: [...article.querySelectorAll('img')].filter(other => imageSource(other) === imageSource(image)).length,
      } : null,
      headingWidth: rect.width,
      fitsViewport: rect.left >= -1 && rect.right <= document.documentElement.clientWidth + 1 &&
        document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
      appearsBeforeBody: body ? rect.bottom <= body.getBoundingClientRect().top + 1 : null,
      containsBody: Boolean(reader?.contains(body)),
      bodyFont: style && parseFloat(style.fontSize),
      bodyLineHeight: style && parseFloat(style.lineHeight),
      bodyWidth: body?.getBoundingClientRect().width,
      sameSectionFont: Boolean(section && style.fontFamily === getComputedStyle(section).fontFamily),
      stickyToc: Boolean(toc && toc.getBoundingClientRect().width &&
        getComputedStyle(toc.parentElement).position === 'sticky' && toc.getBoundingClientRect().right < rect.left),
      mobileToc: Boolean(disclosure?.getBoundingClientRect().width && !disclosure.open &&
        disclosure.querySelector('summary')?.textContent.includes('目录')),
      sectionAnchorResolves: Boolean(section && document.getElementById(section.id) === section &&
        [...article.querySelectorAll('nav a')].some(link => decodeURIComponent(link.hash.slice(1)) === section.id)),
      bodyImageZooms,
    };
  })()`, new URL(path, preview).href, socket => new Promise((resolve, reject) => {
    const requestId = 200;
    const receive = ({ data }) => {
      const message = JSON.parse(data);
      if (message.id !== requestId) return;
      socket.removeEventListener("message", receive);
      if (message.error) reject(new Error(message.error.message));
      else resolve();
    };
    socket.addEventListener("message", receive);
    socket.send(JSON.stringify({ id: requestId, method: "Emulation.setDeviceMetricsOverride", params: {
      ...viewport, deviceScaleFactor: 1, mobile: viewport.width < 640,
    } }));
  }));
}

test("blog reading page groups the original cover, title, byline and time above the body", { skip: !preview, timeout: 90_000 }, async () => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 740 }]) {
    const heading = await measure("/blog/personal-knowledge-base-completed", viewport);
    assert.ok(heading.found, `Missing article heading at ${viewport.width}px (${heading.documentTitle})`);
    assert.equal(heading.titles, 1);
    assert.match(heading.title, /潮汐档案/);
    assert.match(heading.author, /演示作者/);
    assert.equal(heading.published, "2026-11-18");
    assert.match(heading.duration, /[1-9]\d*\s*分钟/);
    assert.ok(heading.context === null || heading.context.length > 0);
    assert.ok(heading.bodyVisible && heading.appearsBeforeBody);
    assert.ok(heading.containsBody && heading.sameSectionFont, "The title and body share the reading layout and the section headings use its type stack");
    assert.ok(heading.bodyFont >= 17 && heading.bodyLineHeight / heading.bodyFont >= 1.8);
    assert.ok(heading.bodyWidth <= 736, "The article keeps a readable line length");
    assert.ok(heading.sectionAnchorResolves, "The directory links to the existing body sections");
    assert.ok(viewport.width >= 1024 ? heading.stickyToc : heading.mobileToc);
    assert.ok(heading.bodyImageZooms, "Inline illustration opens in the viewer, zooms, and returns keyboard focus when closed");
    assert.ok(heading.fitsViewport, `Header or contents overflow at ${viewport.width}px`);
    assert.ok(heading.cover?.naturalWidth, "The expected cover must be an actual loaded image");
    assert.match(heading.cover.source, /personal-knowledge-base-completed\.webp$/);
    assert.ok(heading.cover.width > 0 && heading.cover.height > 0);
    assert.equal(heading.cover.copies, 1);
    assert.equal(heading.cover.zoomWorked, true);
    if (viewport.width >= 1024) assert.ok(heading.cover.width < heading.headingWidth / 2, "Desktop uses a compact cover");
  }
});

test("local resource guide identifies the article without estimating an absent body", { skip: !preview, timeout: 60_000 }, async () => {
  const heading = await measure("/resources/articles/github-beginners-complete-guide", { width: 390, height: 740 });
  assert.ok(heading.found, `Missing resource guide heading (${heading.documentTitle})`);
  assert.equal(heading.titles, 1);
  assert.match(heading.title, /GitHub 小白入门指南/);
  assert.match(heading.author, /無相/);
  assert.equal(heading.published, "2026-09-17");
  assert.equal(heading.duration, null);
  assert.equal(heading.bodyVisible, false);
  assert.ok(heading.fitsViewport, "The guide heading fits on mobile");
});
