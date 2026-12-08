import assert from "node:assert/strict";
import test from "node:test";

const preview = process.env.SANSPHASE_V3_BROWSER_TEST_URL;
const browser = process.env.TEST_BROWSER_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";

function viewport(width, height) {
  return (socket) => new Promise((resolve, reject) => {
    socket.addEventListener("message", function onResize({ data }) {
      const reply = JSON.parse(data);
      if (reply.id !== 200) return;
      socket.removeEventListener("message", onResize);
      if (reply.error) reject(new Error(reply.error.message));
      else resolve();
    });
    socket.send(JSON.stringify({ id: 200, method: "Emulation.setDeviceMetricsOverride", params: {
      width, height, deviceScaleFactor: 1, mobile: width < 640,
    } }));
  });
}

test("book-search filters and counts stay readable in both themes", { skip: !preview, timeout: 90_000 }, async () => {
  const { evaluateInWebGLBrowser } = await import("../../../tests/helpers/webgl-browser.mjs");
  const result = await evaluateInWebGLBrowser(browser, `(async () => {
    const group = document.querySelector('#resource-shelf [role="group"]');
    const filters = Array.from(group.querySelectorAll('button[aria-pressed]'));
    const expander = group.querySelector('button[aria-expanded]');
    const root = document.documentElement;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const paint = color => { context.fillStyle = color; context.fillRect(0, 0, 1, 1); };
    const luminance = () => Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3)
      .map(value => value / 255)
      .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
      .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);

    function measure(button) {
      const style = getComputedStyle(button);
      const pill = button.querySelector('span[aria-hidden="true"]');
      const count = button.querySelector('span:last-child:not([aria-hidden="true"])');
      function contrast(color) {
        context.clearRect(0, 0, 1, 1);
        paint(getComputedStyle(document.body).backgroundColor);
        paint(style.backgroundColor);
        if (pill) paint(getComputedStyle(pill).backgroundColor);
        const background = luminance();
        paint(color);
        const foreground = luminance();
        return (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05);
      }
      return {
        label: button.textContent.trim(), size: parseFloat(style.fontSize),
        textContrast: contrast(style.color),
        countContrast: count ? contrast(getComputedStyle(count).color) : null,
      };
    }

    const themes = {};
    for (const theme of ['light', 'dark']) {
      root.classList.remove('light', 'dark');
      root.classList.add(theme);
      await new Promise(resolve => setTimeout(resolve, 350));
      themes[theme] = [measure(filters[0]), measure(filters[1]), expander && measure(expander)];
    }
    for (let attempts = 0; filters[1].ariaPressed !== 'true' && attempts < 10; attempts++) {
      filters[1].click();
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    await frame();
    return { themes, filterSelected: filters[1].ariaPressed, selected: measure(filters[1]) };
  })()`, new URL("/resources", preview).href);

  assert.equal(result.filterSelected, "true");
  for (const [theme, chips] of Object.entries(result.themes)) {
    for (const chip of chips.filter(Boolean)) {
      assert.ok(chip.size >= 14, `${theme} ${chip.label} uses ${chip.size}px text`);
      assert.ok(chip.textContrast >= 4.5, `${theme} ${chip.label} text has ${chip.textContrast}:1 contrast`);
      if (chip.countContrast !== null) {
        assert.ok(chip.countContrast >= 4.5, `${theme} ${chip.label} count has ${chip.countContrast}:1 contrast`);
      }
    }
  }
  assert.ok(result.selected.textContrast >= 4.5 && result.selected.countContrast >= 4.5);
});

test("resource cards give covers more room while keeping names, VIP and book links", { skip: !preview }, async () => {
  const { evaluateInWebGLBrowser } = await import("../../../tests/helpers/webgl-browser.mjs");
  for (const [width, height] of [[1440, 900], [390, 740]]) {
    const result = await evaluateInWebGLBrowser(browser, `(async () => {
      const shelf = document.querySelector('#resource-shelf');
      const links = Array.from(shelf.querySelectorAll('a[href^="/resources/"]')).filter(link => link.querySelector('h3'));
      const cards = [];
      for (const link of links) {
        const image = link.querySelector('img');
        image.scrollIntoView({ block: 'center', behavior: 'instant' });
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        await image.decode();
        const imageWidth = image.offsetWidth;
        const imageHeight = image.offsetHeight;
        const scale = Math.min(imageWidth / image.naturalWidth, imageHeight / image.naturalHeight);
        const title = link.querySelector('h3');
        const featured = link.classList.contains('group/feat');
        cards.push({
          href: link.getAttribute('href'), title: title.textContent.trim(), text: link.textContent,
          featured, width: link.offsetWidth, bodyHeight: title.parentElement.offsetHeight,
          paintedWidth: image.naturalWidth * scale, paintedHeight: image.naturalHeight * scale,
        });
      }
      return cards;
    })()`, new URL("/resources", preview).href, viewport(width, height));

    assert.equal(result.length, 4);
    const feature = result.find((card) => card.featured);
    const regular = result.filter((card) => !card.featured);
    assert.ok(feature.paintedWidth / feature.width >= (width >= 1024 ? 0.54 : 0.89), `${width}px featured cover occupies too little of the card`);
    if (width < 640) assert.ok(feature.bodyHeight <= 220, `${width}px featured text area is ${feature.bodyHeight}px`);
    assert.match(regular.find(({ href }) => href.endsWith("/knowledge-system-handbook"))?.text ?? "", /VIP/);
    assert.match(regular.find(({ href }) => href === "/resources/articles/github-beginners-complete-guide")?.title ?? "", /GitHub/);
    for (const card of regular) {
      assert.ok(card.title && card.href.startsWith("/resources/"));
      assert.ok(card.paintedHeight > card.bodyHeight, `${width}px ${card.href} image ${card.paintedHeight}px, text ${card.bodyHeight}px`);
      if (width >= 1024) assert.ok(card.width >= 500, `${card.href} is too narrow at ${width}px`);
    }
  }
});

test("book categories show only their own subcategories and intersect with search", { skip: !preview, timeout: 90_000 }, async () => {
  const { evaluateInWebGLBrowser } = await import("../../../tests/helpers/webgl-browser.mjs");
  for (const [width, height] of [[1440, 900], [390, 740]]) {
    const result = await evaluateInWebGLBrowser(browser, String.raw`(async () => {
      const shelf = document.querySelector('#resource-shelf');
      const main = '[aria-label="主分类"]';
      const sub = '[aria-label="子分类"]';
      const creative = 'creative-practice-notebook';
      const video = 'ai-production-field-guide';
      const knowledge = 'knowledge-system-handbook';
      const guide = 'github-beginners-complete-guide';
      const buttons = group => [...(shelf.querySelector(group)?.querySelectorAll('button[aria-pressed]') ?? [])];
      const label = button => button.textContent.trim().replace(/\s*\d+\s*$/, '');
      const byName = (group, name) => buttons(group).find(button => label(button) === name);
      const selected = group => buttons(group).find(button => button.ariaPressed === 'true');
      const bookSlugs = () => [...shelf.querySelectorAll('a[href^="/resources/"]')]
        .filter(link => link.querySelector('h3')).map(link => link.pathname.split('/').at(-1)).sort().join(',');
      const wait = async (condition, description) => {
        for (let i = 0; i < 60; i++) {
          if (condition()) return;
          await new Promise(resolve => setTimeout(resolve, 75));
        }
        throw new Error(description + '; visible books: ' + bookSlugs());
      };
      const expectBooks = (...slugs) => wait(() => bookSlugs() === slugs.sort().join(','), 'Book selection differs');
      const select = async (group, name) => {
        await wait(() => {
          const button = byName(group, name);
          if (!button) return false;
          if (button.ariaPressed === 'true') return true;
          button.click();
          return false;
        }, 'Unable to select filter: ' + name);
      };
      const search = shelf.querySelector('input[type="search"]');
      const setSearch = value => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(search, value);
        search.dispatchEvent(new Event('input', { bubbles: true }));
      };

      await wait(() => selected(main) && label(selected(main)) === '全部', 'Expected all books by default');
      await expectBooks(creative, video, knowledge, guide);
      const noChildrenBeforeSelection = !shelf.querySelector(sub);

      await select(main, 'AI');
      await expectBooks(video);
      const aiChildren = buttons(sub).map(label);
      const searchBounds = search.getBoundingClientRect();
      const mainBounds = shelf.querySelector(main).getBoundingClientRect();
      const headingBounds = shelf.querySelector('h2').getBoundingClientRect();
      const childBounds = shelf.querySelector(sub).getBoundingClientRect();
      const cardBounds = shelf.querySelector('a[href="/resources/' + video + '"]').getBoundingClientRect();
      const categoriesInOrder = searchBounds.bottom <= mainBounds.top && mainBounds.bottom <= headingBounds.top &&
        headingBounds.bottom <= childBounds.top && childBounds.bottom <= cardBounds.top;
      await select(sub, 'AI 影像');
      await expectBooks(video);

      await select(main, '创作与学习');
      await expectBooks(creative, knowledge);
      const creativeChildren = buttons(sub).map(label);
      const subcategoryReset = !selected(sub);
      await select(sub, '个人知识库');
      await expectBooks(knowledge);
      byName(sub, '个人知识库').click();
      await expectBooks(creative, knowledge);
      const subcategoryCleared = !selected(sub) && label(selected(main)) === '创作与学习';
      await select(sub, '个人知识库');
      await expectBooks(knowledge);
      setSearch('创作记录手册');
      await expectBooks();
      await select(sub, '创作实践');
      await expectBooks(creative);

      const shelfRect = shelf.getBoundingClientRect();
      const controlsFit = [...buttons(main), ...buttons(sub)].every(button => {
        const rect = button.getBoundingClientRect();
        return rect.left >= shelfRect.left - 1 && rect.right <= shelfRect.right + 1;
      });
      [...shelf.querySelectorAll('button')].find(button => button.textContent.trim() === '重置筛选').click();
      await expectBooks(creative, video, knowledge, guide);
      const reset = selected(main) && label(selected(main)) === '全部' && search.value === '' && !shelf.querySelector(sub);
      setSearch('ＧＩＴＨＵＢ');
      await expectBooks(guide);
      return {
        noChildrenBeforeSelection, aiChildren, categoriesInOrder, creativeChildren, subcategoryReset, subcategoryCleared, controlsFit,
        reset,
      };
    })()`, new URL("/resources", preview).href, viewport(width, height));

    assert.ok(result.noChildrenBeforeSelection, "subcategories should be scoped to an active main category");
    assert.ok(result.categoriesInOrder, width + "px shelf should place subcategories below the results heading and above book cards");
    assert.deepEqual(result.aiChildren, ["AI 影像"]);
    assert.deepEqual(result.creativeChildren.toSorted(), ["个人知识库", "创作实践"].toSorted());
    assert.ok(result.subcategoryReset && result.reset, "switching main categories and clearing filters reset the child selection");
    assert.ok(result.subcategoryCleared, "clicking an active child returns to the main category's book list");
    assert.ok(result.controlsFit, width + "px shelf spills past its boundaries");
  }
});
