import assert from 'node:assert/strict';
import test from 'node:test';
import { createFrontendIntegrationPreview } from '../scripts/preview-frontend-integration.ts';
import { evaluateInWebGLBrowser, v3ScrollReady } from './helpers/webgl-browser.mjs';

const build = process.env.SANSPHASE_TEST_V3_BUILD;
const browser = process.env.SANSPHASE_UI_TEST_BROWSER;

async function readerSession(origin, email) {
  const response = await fetch(`${origin}/api/reader/login`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Reader-Request': '1' },
    body: JSON.stringify({ email, password: 'DemoLogin2026!' }),
  });
  assert.equal(response.status, 200);
  const session = response.headers.get('set-cookie')?.split(';')[0];
  assert.ok(session);
  return session;
}

function browserControls(socket) {
  let id = 90;
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const current = ++id;
    const receive = event => {
      const message = JSON.parse(event.data);
      if (message.id !== current) return;
      socket.removeEventListener('message', receive);
      if (message.error || message.result?.exceptionDetails) reject(Error(JSON.stringify(message.error || message.result.exceptionDetails)));
      else resolve(message.result);
    };
    socket.addEventListener('message', receive);
    socket.send(JSON.stringify({ id: current, method, params }));
  });
  const evaluate = async expression => (await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
  const waitFor = async expression => {
    for (let attempt = 0; attempt < 70; attempt++) {
      if (await evaluate(expression).catch(() => false)) return;
      await new Promise(resolve => setTimeout(resolve, 80));
    }
    const page = await evaluate(`({ path: location.pathname, search: location.search, language: document.documentElement.lang, main: document.querySelector('main')?.innerText.slice(0, 400), readingLabels: [...document.querySelectorAll('article details [aria-label]')].map(element => element.getAttribute('aria-label')) })`).catch(() => null);
    assert.fail(`Browser expression did not become true: ${expression}\n${JSON.stringify(page)}`);
  };
  const installCookie = async (origin, session) => {
    const separator = session.indexOf('=');
    const installed = await call('Network.setCookie', { url: origin, name: session.slice(0, separator), value: session.slice(separator + 1), httpOnly: true, sameSite: 'Strict' });
    assert.equal(installed.success, true);
  };
  return { call, evaluate, waitFor, installCookie };
}

test('V3 keeps the book overview layout when a reader opens a chapter', { skip: !build || !browser, timeout: 90000 }, async t => {
  const preview = await createFrontendIntegrationPreview({ frontend: 'v3', port: 0, buildAssets: false, v3AppDirectory: build });
  t.after(preview.close);
  const cookie = await readerSession(preview.origin, 'reader@example.test');
  const overview = `/resources/${preview.fixtures.slugs.publicBook}`;
  const chapter = `${overview}/local-one`;
  await evaluateInWebGLBrowser(browser, 'document.documentElement.lang', 'about:blank', async socket => {
    const { call, evaluate, waitFor, installCookie } = browserControls(socket);
    await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await installCookie(preview.origin, cookie);
    const open = async path => {
      await call('Page.navigate', { url: preview.origin + path });
      await waitFor(`location.pathname === ${JSON.stringify(path)} && !!document.querySelector('.article-reader-surface')`);
    };
    const dimensions = () => evaluate(`(() => {
      const surface = document.querySelector('.article-reader-surface');
      const rect = surface.getBoundingClientRect();
      const directory = document.querySelector('[data-book-directory]').closest('nav').getBoundingClientRect();
      return {
        left: Math.round(rect.left), width: Math.round(rect.width),
        padding: getComputedStyle(surface).paddingInlineStart,
        railLeft: Math.round(directory.left), railWidth: Math.round(directory.width)
      };
    })()`);
    await open(overview);
    const overviewFrame = await dimensions();
    assert.ok(overviewFrame.width > 0 && overviewFrame.railWidth > 0);
    await evaluate(`document.querySelector('[data-book-directory] a[href="${chapter}"]').click()`);
    await waitFor(`location.pathname === ${JSON.stringify(chapter)} && !!document.querySelector('#published-book-body p')`);
    assert.deepEqual(await dimensions(), overviewFrame, 'opening a chapter keeps the overview directory and reading card in the same place');
    assert.equal(await evaluate(`document.querySelector('[data-book-directory] a[href="${chapter}"]').getAttribute('aria-current')`), 'page');

    await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 740, deviceScaleFactor: 1, mobile: true });
    await waitFor('document.documentElement.clientWidth <= 390');
    assert.equal(await evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1'), true);
    assert.ok(await evaluate("document.querySelector('[data-book-directory]').getBoundingClientRect().width > 0"));
  });
});

test('V3 preserves bookmarks, follows book subsections and offers author contact at the VIP gate', { skip: !build || !browser, timeout: 90000 }, async t => {
  const preview = await createFrontendIntegrationPreview({ frontend: 'v3', port: 0, buildAssets: false, v3AppDirectory: build });
  t.after(preview.close);
  const slug = preview.fixtures.slugs.vipBook;
  const overview = `/en/resources/${slug}`;
  const chapter = `${overview}/local-two`;
  const media = `/api/media/${preview.fixtures.vipIllustrationId}?view=content`;
  const cookie = await readerSession(preview.origin, 'vip@example.test');
  const ordinaryCookie = await readerSession(preview.origin, 'reader@example.test');
  const response = await fetch(`${preview.origin}/api/content?view=detail&kind=resource-center&id=${slug}`, { headers: { Cookie: cookie } });
  assert.equal(response.status, 200);
  const { item } = await response.json();
  const recordId = String(item.recordId);
  const publicDetail = await fetch(`${preview.origin}/api/content?view=detail&kind=resource-center&id=${preview.fixtures.slugs.publicBook}`, { headers: { Cookie: cookie } });
  assert.equal(publicDetail.status, 200);
  const publicRecordId = String((await publicDetail.json()).item.recordId);
  const anchor = { chapter: 'local-two', block: 'local-heading-two', offset: 0, part: 0, revision: item.book.revision, title: 'Original V2 bookmark' };
  const previous = JSON.stringify({ [recordId]: { progress: anchor, bookmarks: [anchor] } });
  const result = await evaluateInWebGLBrowser(browser, 'document.documentElement.lang', 'about:blank', async socket => {
    const { call, evaluate, waitFor, installCookie } = browserControls(socket);
    await call('Emulation.setDeviceMetricsOverride', { width: 1100, height: 650, deviceScaleFactor: 1, mobile: false });
    await installCookie(preview.origin, ordinaryCookie);
    await call('Page.navigate', { url: preview.origin + '/resources' });
    const search = "document.querySelector('#resource-shelf input[type=search]')";
    const select = "document.querySelector('#resource-shelf select')";
    const guidePath = `/resources/articles/${preview.fixtures.slugs.resource}`;
    const guide = `document.querySelector('#resource-shelf a[href="${guidePath}"]')`;
    const count = "document.querySelector('#resource-shelf [role=status]').textContent.trim()";
    const mainCategory = label => `[...document.querySelectorAll('[aria-label="主分类"] button')].find(button => button.textContent.startsWith(${JSON.stringify(label)}))`;
    const child = "document.querySelector('[aria-label=子分类] button')";
    await waitFor(`${select}?.value === 'shelf' && !!${guide}`);
    await waitFor(`(() => {
      ${mainCategory('AI')}.click();
      return ${mainCategory('AI')}.getAttribute('aria-pressed') === 'true';
    })()`);
    await waitFor(`${child}?.textContent.startsWith('AI 智能体')`);
    assert.equal(await evaluate(`document.querySelector('[aria-label=子分类]').compareDocumentPosition(document.querySelector('#resource-shelf h2')) & Node.DOCUMENT_POSITION_PRECEDING`), 2);
    assert.equal(await evaluate("document.querySelector('[aria-label=子分类]').textContent.includes('该分类全部')"), false);
    await evaluate(`${child}.click()`);
    await waitFor(`${child}?.getAttribute('aria-pressed') === 'true'`);
    await evaluate(`${search}.focus()`);
    await call('Input.insertText', { text: 'GitHub 创建仓库' });
    await waitFor(`${search}?.value === 'GitHub 创建仓库' && !${guide} && ${count} === '共 0 项'`);
    await evaluate(`${mainCategory('全部')}.click()`);
    await waitFor(`!!${guide}?.querySelector('h3') && ${count} === '共 1 项 · 显示 1–1 项'`);
    await evaluate(`${guide}.click()`);
    await waitFor(`location.pathname === ${JSON.stringify(guidePath)} && !!document.querySelector('[data-article-heading]')`);

    await installCookie(preview.origin, cookie);
    await call('Page.navigate', { url: `${preview.origin}/__local-test` });
    await waitFor(`location.origin === ${JSON.stringify(preview.origin)} && location.pathname === '/__local-test' && !!document.querySelector('h1')`);
    await evaluate(`localStorage.setItem('sansphase-book-reading-v1', ${JSON.stringify(previous)})`);
    const snapshots = `(JSON.parse(localStorage.getItem('sansphase-book-reading-v1'))[${JSON.stringify(recordId)}])`;
    await call('Page.navigate', { url: preview.origin + overview });
    await waitFor(`location.pathname === ${JSON.stringify(overview)} && [...document.links].some(link => link.textContent === 'Continue reading')`);
    assert.equal(await evaluate(`[...document.querySelectorAll('article summary')].some(summary => summary.textContent.trim() === 'Bookmarks')`), true);
    assert.equal(await evaluate(`[...document.links].find(link => link.textContent === 'Continue reading').getAttribute('href')`), `${chapter}?block=local-heading-two&offset=0`);
    await evaluate(`[...document.links].find(link => link.textContent === 'Continue reading').click()`);
    const scanLink = "document.querySelector('[data-classical-scan-image] a[aria-haspopup=dialog]')";
    await waitFor(`location.pathname === ${JSON.stringify(chapter)} && location.search.includes('block=local-heading-two') && ${scanLink}?.querySelector('img')?.naturalWidth > 0`);
    await waitFor(`!!document.querySelector('nav a[href$="?block=local-heading-two&offset=0"]')`);
    assert.equal(await evaluate("document.querySelectorAll('[data-classical-grid] > article img').length"), 0, 'the VIP illustration and book cover stay out of the reading column');
    assert.equal(await evaluate(`${scanLink}.getAttribute('href')`), media);

    await evaluate(`${scanLink}.focus()`);
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await waitFor(`document.querySelector('dialog[open] img')?.getAttribute('src') === ${JSON.stringify(media)}
      && !!document.querySelector('dialog[open] [data-article-zoom-controls]')`);
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await waitFor(`document.querySelector('dialog[open]') === null && document.activeElement === ${scanLink}`);

    await waitFor(`!!document.querySelector('button[aria-label^="Remove bookmark"]')`);
    await evaluate(`(() => {
      const remove = document.querySelector('button[aria-label^="Remove bookmark"]');
      remove.closest('details').open = true;
      remove.click();
    })()`);
    await waitFor(`${snapshots}.bookmarks.length === 0`);
    await evaluate(`[...document.querySelectorAll('button')].find(button => button.textContent === 'Toggle bookmark at this position').click()`);
    await waitFor(`${snapshots}.bookmarks.length === 1 && ${snapshots}.bookmarks[0].chapter === 'local-two'`);
    await call('Page.reload');
    await waitFor(`!!document.querySelector('button[aria-label^="Remove bookmark"]')`);

    const chineseOverview = `/resources/${slug}`;
    await call('Page.navigate', { url: preview.origin + chineseOverview });
    await waitFor(`location.pathname === ${JSON.stringify(chineseOverview)} && document.documentElement.lang === 'zh-CN' && [...document.links].some(link => link.textContent === '继续上次阅读')`);
    assert.equal(await evaluate(`[...document.querySelectorAll('article summary')].some(summary => summary.textContent.trim() === '书签')`), true);

    const publicChapter = `/resources/${preview.fixtures.slugs.publicBook}/local-one`;
    await call('Page.navigate', { url: preview.origin + publicChapter });
    await waitFor(`location.pathname === ${JSON.stringify(publicChapter)} && document.readyState === 'complete' && !!document.querySelector('[data-book-directory] details') && ${v3ScrollReady}`);
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    const shortDirectory = await evaluate(`(() => {
      const pane = document.querySelector('[data-book-directory]');
      pane.querySelector('details').open = false;
      scrollTo({ top: 240, behavior: 'instant' });
      const frame = pane.getBoundingClientRect();
      return { x: frame.left + 10, y: frame.top + 20, short: pane.scrollHeight === pane.clientHeight, scrollY };
    })()`);
    assert.equal(shortDirectory.short, true, 'the short directory has no internal overflow');
    await call('Input.dispatchMouseEvent', { type: 'mouseWheel', x: shortDirectory.x, y: shortDirectory.y, deltaX: 0, deltaY: 95 });
    await waitFor(`scrollY > ${shortDirectory.scrollY}`);

    const publicOverview = `/resources/${preview.fixtures.slugs.publicBook}`;
    await evaluate(`document.querySelector('nav a[href="${publicOverview}"]').click()`);
    await waitFor(`location.pathname === ${JSON.stringify(publicOverview)} && !document.getElementById('published-book-body') && scrollY === 0`);
    await evaluate("window.scrollTo({ top: 500, behavior: 'instant' })");
    assert.ok(await evaluate('scrollY') > 100, 'the chapter link is followed from a scrolled overview');
    await evaluate(`document.querySelector('article a[href="${publicChapter}"]').click()`);
    await waitFor(`location.pathname === ${JSON.stringify(publicChapter)} && !!document.querySelector('[data-book-directory] details') && scrollY === 0`);

    await call('Emulation.setDeviceMetricsOverride', { width: 1100, height: 450, deviceScaleFactor: 1, mobile: false });
    await evaluate("document.querySelector('[data-book-directory] details').open = true");
    const firstSection = `document.querySelector('#published-book-body [data-book-block="local-toc-1"] h3')`;
    const lastSection = `document.querySelector('#published-book-body [data-book-block="local-toc-12"] h3')`;
    await waitFor(`location.pathname === ${JSON.stringify(publicChapter)} && !!${firstSection}`);
    assert.equal(await evaluate("document.querySelector('[data-classical-reader]') === null"), true, 'the existing AI book uses its usual reader style');
    assert.equal(await evaluate(`${firstSection}.closest('[data-book-part]').dataset.bookPart`), '0');
    assert.equal(await evaluate(`!${lastSection}`), true, 'the later text is not present on initial navigation');
    const paragraphGap = await evaluate(`getComputedStyle(${firstSection}.closest('[data-book-block]')).marginTop`);
    assert.ok(Number.parseFloat(paragraphGap) > 0, 'the reader retains spacing between its paragraphs');
    assert.equal(await evaluate(`[...document.querySelectorAll('article a')].some(link => new URL(link.href).searchParams.has('part'))`), false);
    function scrollToSubsection(index) {
      return evaluate(`(() => {
        const heading = document.querySelector('#published-book-body [data-book-block="local-toc-${index}"] h3');
        const top = scrollY + heading.getBoundingClientRect().top - 156;
        scrollTo({ top, behavior: 'instant' });
        return scrollY;
      })()`);
    }
    const chapterNav = `document.querySelector('nav a[href="${publicChapter}"][aria-current="page"]').closest('nav')`;
    const currentLink = `${chapterNav}.querySelector('[aria-current="location"]')`;
    await scrollToSubsection(2);
    await waitFor(`${currentLink}?.getAttribute('href').endsWith('?block=local-toc-2&offset=0')`);
    // Chrome can update 100dvh one frame after the viewport resize.
    await waitFor(`getComputedStyle(${chapterNav}).position === 'sticky' && ${chapterNav}.getBoundingClientRect().bottom <= innerHeight`);
    const beforeFollow = await scrollToSubsection(4);
    await waitFor(`${currentLink}?.getAttribute('href').endsWith('?block=local-toc-4&offset=0')`);
    assert.ok(await evaluate(`(() => {
      const pane = document.querySelector('[data-book-directory]');
      const current = ${currentLink}.getBoundingClientRect();
      const frame = pane.getBoundingClientRect();
      return pane.scrollTop > 0 && current.top >= frame.top - 1 && current.bottom <= frame.bottom + 1;
    })()`), 'the long directory scrolls internally to reveal the active subsection');
    assert.equal(await evaluate('scrollY'), beforeFollow, 'directory active-state updates do not move the document');

    await evaluate(`${chapterNav}.querySelector('a[href$="?block=local-toc-7&offset=0"]').click()`);
    await waitFor(`location.search.includes('block=local-toc-7') && !!document.querySelector('#published-book-body [data-book-block="local-toc-7"] h3') && ${currentLink}?.getAttribute('href').endsWith('?block=local-toc-7&offset=0')`);
    assert.equal(await evaluate(`!${firstSection} && !${lastSection}`), true, 'a subsection link loads its own fragment');
    const earlierText = "document.querySelector('[data-book-continue=earlier]')";
    await evaluate(`${earlierText}.click()`);
    await waitFor(`!!${firstSection} && ${currentLink}?.getAttribute('href').endsWith('?block=local-toc-7&offset=0')`);

    await call('Page.navigate', { url: `${preview.origin}${publicChapter}?part=2` });
    const secondPartStart = `document.querySelector('#published-book-body [data-book-part="1"] [data-book-block]')`;
    await waitFor(`location.search === '?part=2' && Math.abs(${secondPartStart}?.getBoundingClientRect().top - 150) < 12`);
    assert.equal(await evaluate(`!${firstSection} && !${lastSection}`), true, 'a legacy part link positions the requested fragment');
    await evaluate(`[...document.querySelectorAll('article button')].find(button => button.textContent.trim() === '添加或取消当前位置的书签').click()`);
    const publicSnapshots = `JSON.parse(localStorage.getItem('sansphase-book-reading-v1'))?.[${JSON.stringify(publicRecordId)}]`;
    await waitFor(`${publicSnapshots}?.bookmarks.some(mark => mark.chapter === 'local-one' && mark.part === 1)`);

    await evaluate(`document.querySelector('nav a[href="${publicChapter}"][aria-current="page"]').click()`);
    await waitFor(`location.search === '' && !!${firstSection} && scrollY === 0`);

    await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 740, deviceScaleFactor: 1, mobile: true });
    await waitFor(`getComputedStyle(${chapterNav}).position === 'static' && getComputedStyle(document.querySelector('[data-book-directory]')).overflowY === 'visible'`);

    await installCookie(preview.origin, ordinaryCookie);
    const trial = `/resources/${preview.fixtures.slugs.trialBook}/trial-one`;
    const locked = `/resources/${preview.fixtures.slugs.trialBook}/trial-two`;
    const trialBody = `document.querySelector('#published-book-body')?.textContent.includes('LOCAL TRIAL OPEN TEXT')`;
    await call('Page.navigate', { url: preview.origin + trial });
    await waitFor(`location.pathname === ${JSON.stringify(trial)} && ${trialBody}`);
    const nextTrialLink = `document.querySelector('article nav a[href="${locked}"]')`;
    assert.match(await evaluate(`${nextTrialLink}?.textContent`), /下一章 · VIP/);
    await evaluate(`${nextTrialLink}.click()`);
    const prompt = "document.querySelector('[data-book-chapter-locked]')";
    await waitFor(`location.pathname === ${JSON.stringify(locked)} && !!${prompt}`);
    const access = "document.querySelector('[data-book-vip-access]')";
    const copyUid = `${access}.querySelector('[data-vip-copy-uid]')`;
    const contact = await evaluate(`(() => {
      const link = ${access}.querySelector('[data-vip-contact]');
      return { url: link.href, target: link.target, noreferrer: link.relList.contains('noreferrer') };
    })()`);
    assert.deepEqual(contact, { url: 'https://wpa.qq.com/msgrd?v=3&uin=000000000&site=local-preview', target: '_blank', noreferrer: true });
    assert.match(await evaluate(`${access}.textContent`), /\b980001\b/);
    await evaluate(`Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async text => { window.copiedVipUid = text; },
    } })`);
    await waitFor(`(() => {
      if (window.copiedVipUid === undefined) ${copyUid}.click();
      return window.copiedVipUid !== undefined;
    })()`);
    assert.equal(await evaluate('window.copiedVipUid'), '980001');
    assert.equal(await evaluate('location.pathname'), locked);
    assert.equal(await evaluate("document.querySelector('#published-book-body') === null"), true);
    assert.equal(await evaluate("document.querySelector('[data-section-chapter=trial-two]')?.getAttribute('aria-current')"), 'page');
    await evaluate(`document.querySelector('article nav a[href="${trial}"]').click()`);
    await waitFor(`location.pathname === ${JSON.stringify(trial)} && ${trialBody}`);
  });
  assert.equal(result, 'zh-CN');
});

test('V3 classical reader keeps image position fixed and synchronizes it with independently scrolling text', { skip: !build || !browser, timeout: 90000 }, async t => {
  const previousBookFlag = process.env.SANSPHASE_PREVIEW_CLASSICAL_BOOK;
  const previousScanFlag = process.env.SANSPHASE_PREVIEW_CLASSICAL_SCAN_FIXTURES;
  let preview;
  try {
    process.env.SANSPHASE_PREVIEW_CLASSICAL_BOOK = '1';
    process.env.SANSPHASE_PREVIEW_CLASSICAL_SCAN_FIXTURES = '1';
    preview = await createFrontendIntegrationPreview({ frontend: 'v3', port: 0, buildAssets: false, v3AppDirectory: build });
  } finally {
    if (previousBookFlag === undefined) delete process.env.SANSPHASE_PREVIEW_CLASSICAL_BOOK;
    else process.env.SANSPHASE_PREVIEW_CLASSICAL_BOOK = previousBookFlag;
    if (previousScanFlag === undefined) delete process.env.SANSPHASE_PREVIEW_CLASSICAL_SCAN_FIXTURES;
    else process.env.SANSPHASE_PREVIEW_CLASSICAL_SCAN_FIXTURES = previousScanFlag;
  }
  t.after(preview.close);

  const overview = '/resources/local-zhuangzi';
  const chapter = `${overview}/xiaoyaoyou`;
  const chapterWithScans = '/resources/local-zhuangzi/yingshi';
  const response = await fetch(preview.origin + chapter);
  assert.equal(response.status, 200, preview.diagnostics());
  const guestPage = await response.text();
  assert.ok(guestPage.includes(`href="/account?return=${encodeURIComponent(chapter)}"`), 'a visitor is directed to sign in');
  assert.doesNotMatch(guestPage, /data-classical-original|北冥/);
  const session = await readerSession(preview.origin, 'reader@example.test');
  const firstChapterResponse = await fetch(preview.origin + chapterWithScans, { headers: { Cookie: session } });
  assert.equal(firstChapterResponse.status, 200, preview.diagnostics());
  const initialChapterPage = await firstChapterResponse.text();
  assert.match(initialChapterPage, /data-book-part="0"/);
  assert.doesNotMatch(initialChapterPage, /local-scan-text-two|data-book-part="1"/, 'the response contains only the selected fragment');

  await evaluateInWebGLBrowser(browser, 'document.documentElement.lang', 'about:blank', async socket => {
    const { call, evaluate, waitFor, installCookie } = browserControls(socket);
    const reader = "document.querySelector('[data-classical-reader]')";
    const grid = `${reader}?.querySelector('[data-classical-grid]')`;
    const toggle = `${reader}?.querySelector('[data-classical-directory-toggle]')`;
    const directory = `${reader}?.querySelector('[data-book-directory]')`;
    const article = `${grid}?.querySelector(':scope > article')`;
    const scan = `${reader}?.querySelector('aside[data-classical-scan]')`;
    const scanVisibility = `${reader}?.querySelector('[data-classical-directory-heading] button[data-classical-scan-visibility]')`;
    const scanToggle = `${scan}?.querySelector('[data-classical-scan-toggle]')`;
    const scanContent = `${scan}?.querySelector('[data-classical-scan-content]')`;
    const scanStage = `${scan}?.querySelector('[data-classical-scan-stage]')`;
    const scanImageLink = `${scan}?.querySelector('[data-classical-scan-image] a[aria-haspopup=dialog]')`;
    const original = "document.querySelector('#published-book-body [data-classical-original]')";
    const commentary = "document.querySelector('#published-book-body [data-classical-commentary]')";
    const readingBody = "document.getElementById('published-book-body')";
    const noPageOverflow = 'document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1';

    await installCookie(preview.origin, session);
    await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await call('Page.navigate', { url: preview.origin + overview });
    const overviewCover = `${reader}?.querySelector('.article-reader-surface > img')`;
    await waitFor(`location.pathname === ${JSON.stringify(overview)} && ${overviewCover}?.getAttribute('width') === '1600'`);
    await evaluate(`(async () => {
      const image = ${overviewCover};
      image.scrollIntoView({ block: 'center', behavior: 'instant' });
      await image.decode();
    })()`);
    const coverBounds = await evaluate(`(() => {
      const image = ${overviewCover};
      const { width, height, right } = image.getBoundingClientRect();
      const article = image.parentElement;
      const style = getComputedStyle(article);
      const contentWidth = article.clientWidth - parseFloat(style.paddingInlineStart) - parseFloat(style.paddingInlineEnd);
      return { width, height, right, contentWidth, scrollWidth: document.documentElement.scrollWidth };
    })()`);
    assert.ok(coverBounds.width <= coverBounds.contentWidth + 1, 'the 1600px source cover fits the mobile article content');
    assert.ok(coverBounds.right <= 391 && coverBounds.scrollWidth <= 391, 'the cover does not create horizontal overflow');
    assert.ok(Math.abs(coverBounds.height - coverBounds.width * 9 / 16) <= 1, 'the cover keeps its original 16:9 proportions');

    await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 850, deviceScaleFactor: 1, mobile: false });
    await call('Page.navigate', { url: preview.origin + chapter });
    await waitFor(`location.pathname === ${JSON.stringify(chapter)} && !!${reader}`);
    assert.match(await evaluate(`${original}?.textContent ?? ''`), /北冥/);
    assert.ok(await evaluate(`${commentary}?.textContent.trim()`), 'commentary is independently identified in the reading body');
    assert.equal(await evaluate(`(() => {
      const panels = [...${grid}.children];
      const scanIndex = panels.indexOf(${scan});
      const directoryPanel = panels.find(panel => panel.contains(${directory}));
      const article = panels.find(panel => panel.matches('article') && panel.contains(${original}));
      if (!directoryPanel || scanIndex < 0 || !article) return false;
      const directoryBounds = directoryPanel.getBoundingClientRect();
      const scanBounds = ${scan}.getBoundingClientRect();
      const articleBounds = article.getBoundingClientRect();
      return panels.indexOf(directoryPanel) < scanIndex && scanIndex < panels.indexOf(article)
        && directoryBounds.width > 0 && scanBounds.width > 0 && articleBounds.width > 0
        && directoryBounds.right <= scanBounds.left && scanBounds.right <= articleBounds.left;
    })()`), true, 'desktop places the directory, scan and reading text in three distinct columns');
    assert.equal(await evaluate(`(() => {
      const panels = [...${grid}.children, ${scanStage}];
      return panels.every(panel => {
        const style = getComputedStyle(panel);
        const borders = [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth];
        return style.borderRadius === '0px' && style.boxShadow === 'none'
          && style.backgroundColor === 'rgba(0, 0, 0, 0)' && style.backgroundImage === 'none'
          && borders.filter(width => Number.parseFloat(width) > 0).length <= 1;
      });
    })()`), true, 'desktop panes sit directly on the same canvas without separate cards');
    assert.match(await evaluate(`${scanStage}?.textContent ?? ''`), /原书影像待补/);
    assert.equal(await evaluate(`${scanStage}?.querySelector('img, button, a') === null`), true, 'an empty scan stage has no broken image or zoom control');
    assert.ok(await evaluate(`${scanStage}?.getBoundingClientRect().height >= 144`), 'the empty state reserves a visible scan area');
    const readingText = await evaluate(`${readingBody}.innerText`);
    assert.doesNotMatch(readingText, /插图待补/, 'the old illustration placeholder is absent from the visible text');
    assert.match(readingText, /大船需要深水托起/);
    assert.equal(await evaluate(`${article}.querySelectorAll('img').length`), 0, 'the right column omits the book cover even when the chapter has no scans');
    assert.ok(await evaluate(`${directory}?.getClientRects().length`), 'desktop readers can see the directory directly');
    assert.equal(await evaluate(`!!${toggle}?.getClientRects().length`), false, 'desktop has no mobile directory control');
    assert.ok(await evaluate(`${scanContent}?.getClientRects().length`), 'desktop readers can see the scan panel directly');
    assert.equal(await evaluate(`!!${scanToggle}?.getClientRects().length`), false, 'desktop has no mobile scan control');

    const themeButton = "document.querySelector('button[aria-label=切换主题]')";
    const dark = "document.documentElement.classList.contains('dark')";
    const foreground = `getComputedStyle(${original}).color`;
    const startedDark = await evaluate(dark);
    const initialForeground = await evaluate(foreground);
    await waitFor(`(() => {
      if (${dark} !== ${startedDark}) return true;
      if (Date.now() - (window.classicalThemeClick ?? 0) > 1250 && ${themeButton}) {
        window.classicalThemeClick = Date.now();
        ${themeButton}.click();
      }
      return false;
    })()`);
    await waitFor(`${foreground} !== ${JSON.stringify(initialForeground)}`);

    await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 740, deviceScaleFactor: 1, mobile: true });
    await waitFor(`${toggle}?.getClientRects().length > 0 && document.documentElement.clientWidth <= 391`);
    assert.equal(await evaluate(`${toggle}.getAttribute('aria-expanded')`), 'false');
    assert.equal(await evaluate(`!!${directory}?.getClientRects().length`), false);
    assert.ok(await evaluate(`${scanToggle}?.getClientRects().length`), 'mobile readers can reveal the scan panel');
    assert.equal(await evaluate(`!!${scanVisibility}?.getClientRects().length`), false, 'mobile keeps only its existing scan disclosure');
    assert.equal(await evaluate(`${scanToggle}?.getAttribute('aria-expanded')`), 'false');
    assert.equal(await evaluate(`!!${scanContent}?.getClientRects().length`), false);
    assert.ok(await evaluate(noPageOverflow), 'the width of the reading page fits the mobile viewport');
    assert.ok(await evaluate(`${original}?.getClientRects().length && ${commentary}?.getClientRects().length`), 'both text types remain visible on mobile');
    await evaluate("window.scrollTo({ top: 180, behavior: 'instant' })");
    assert.ok(await evaluate(`window.scrollY > 0 && ${article}.scrollTop === 0 && getComputedStyle(${article}).overflowY === 'visible'`), 'mobile continues to scroll the chapter with the document');

    await evaluate(`${toggle}.click()`);
    await waitFor(`${toggle}?.getAttribute('aria-expanded') === 'true' && ${directory}?.getClientRects().length > 0`);
    assert.ok(await evaluate(`document.getElementById(${toggle}.getAttribute('aria-controls'))?.contains(${directory})`), 'the toggle identifies the controlled directory');
    assert.ok(await evaluate(noPageOverflow), 'the expanded directory fits the mobile viewport');
    await evaluate(`${toggle}.click()`);
    await waitFor(`${toggle}?.getAttribute('aria-expanded') === 'false' && !${directory}?.getClientRects().length`);

    await evaluate(`${scanToggle}.click()`);
    await waitFor(`${scanToggle}?.getAttribute('aria-expanded') === 'true' && ${scanContent}?.getClientRects().length > 0`);
    assert.ok(await evaluate(`document.getElementById(${scanToggle}.getAttribute('aria-controls'))?.contains(${scanContent})`), 'the scan toggle identifies the controlled panel');
    assert.ok(await evaluate(`${scanStage}?.getBoundingClientRect().height >= 144 && ${noPageOverflow}`), 'the open scan stage is visible and fits the mobile viewport');
    await evaluate(`${scanToggle}.click()`);
    await waitFor(`${scanToggle}?.getAttribute('aria-expanded') === 'false' && !${scanContent}?.getClientRects().length`);

    await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 850, deviceScaleFactor: 1, mobile: false });
    const continuationRequests = [];
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (message.method !== 'Network.requestWillBeSent') return;
      const url = new URL(message.params.request.url);
      if (url.pathname === '/api/content' && url.searchParams.get('view') === 'book-part') {
        continuationRequests.push([url.searchParams.get('chapter'), Number(url.searchParams.get('part'))]);
      }
    });
    await call('Network.enable');
    await call('Page.navigate', { url: preview.origin + chapterWithScans });
    await waitFor(`location.pathname === ${JSON.stringify(chapterWithScans)} && !!${scanImageLink}`);
    const scanImage = `${scanImageLink}?.querySelector('img')`;
    const previousScan = `${scan}?.querySelector('button[data-classical-scan-previous]')`;
    const nextScan = `${scan}?.querySelector('button[data-classical-scan-next]')`;
    const scanPage = `${scan}?.querySelector('[data-classical-scan-page]')?.textContent.trim()`;
    const firstText = `${article}?.querySelector('[data-book-block="local-scan-text-one"]')`;
    const secondText = `${article}?.querySelector('[data-book-block="local-scan-text-two"]')`;
    const figureText = `${article}?.querySelector('[data-book-block="local-scan-text-figure"]')`;
    const visibleScan = `${scanImage}?.naturalWidth > 0 && ${scanImage}.naturalHeight > 0
      && ${scanImage}.getBoundingClientRect().width > 0`;
    const rightImages = `${article}.querySelectorAll('img').length`;
    await waitFor(`${visibleScan} && ${scanPage} === '1 / 1'`);
    assert.equal(await evaluate(`!!${scanImageLink}.querySelector(':scope > span[aria-hidden="true"]')`), false, 'the classical scan has no floating zoom icon');
    assert.equal(await evaluate(`!${secondText}`), true);
    assert.deepEqual(continuationRequests, [], 'idle readers do not request more fragments');
    const firstImageSrc = await evaluate(`${scanImage}.src`);
    assert.equal(await evaluate(`${previousScan}.disabled`), true);
    assert.equal(await evaluate(rightImages), 0, 'the right column contains no image elements, including the chapter heading cover');

    const startingPosition = await evaluate(`(() => {
      const frame = ${article}.getBoundingClientRect();
      const columnTop = element => element.getBoundingClientRect().top;
      return {
        x: Math.round(frame.left + frame.width / 2),
        y: Math.round(Math.min(frame.bottom, innerHeight) - 48),
        document: scrollY,
        article: ${article}.scrollTop,
        scan: columnTop(${scan}),
        directory: columnTop(${directory}.closest('nav')),
      };
    })()`);
    const panesStayPut = `scrollY === ${startingPosition.document}
      && Math.abs(${scan}.getBoundingClientRect().top - ${startingPosition.scan}) < 1
      && Math.abs(${directory}.closest('nav').getBoundingClientRect().top - ${startingPosition.directory}) < 1`;
    assert.ok(await evaluate(`${firstText} && ${article}.scrollHeight > ${article}.clientHeight`));
    await call('Input.dispatchMouseEvent', {
      type: 'mouseWheel', x: startingPosition.x, y: startingPosition.y, deltaX: 0, deltaY: 120,
    });
    await waitFor(`${article}.scrollTop > ${startingPosition.article}`);
    assert.ok(await evaluate(panesStayPut), 'scrolling the right text does not move either remaining column or the document');
    assert.equal(await evaluate(scanPage), '1 / 1', 'scrolling within text that belongs to the current scan leaves its page unchanged');

    await evaluate(`${article}.scrollTo({ top: ${article}.scrollHeight, behavior: 'instant' })`);
    await waitFor(`!!${secondText}`);
    assert.ok(continuationRequests.length > 0, 'the browser requests further fragments while reading');
    assert.ok(continuationRequests.every(([chapterId, part]) => chapterId === 'yingshi' && part > 0), 'continuations stay inside the open chapter');
    const scrollToText = text => `(() => {
      const pane = ${article};
      const top = ${text}.getBoundingClientRect().top - pane.getBoundingClientRect().top;
      pane.scrollTo({ top: pane.scrollTop + top - 8, behavior: 'instant' });
    })()`;
    const scrollToSecondText = scrollToText(secondText);
    await evaluate(scrollToSecondText);
    await waitFor(`${scanPage} === '2 / 2' && ${visibleScan}`);
    const secondImageSrc = await evaluate(`${scanImage}.src`);
    assert.notEqual(secondImageSrc, firstImageSrc);
    assert.equal(await evaluate(rightImages), 0, 'the second scan also appears only in the middle pane');
    assert.ok(await evaluate(panesStayPut), 'after crossing the mapped boundary the image changes in place');

    await evaluate(`${article}.scrollTo({ top: 0, behavior: 'instant' })`);
    await waitFor(`${scanPage} === '1 / 2' && ${scanImage}?.src === ${JSON.stringify(firstImageSrc)}`);
    const textAtReadingPosition = text => `(() => {
      const top = ${text}.getBoundingClientRect().top - ${article}.getBoundingClientRect().top;
      return top >= -4 && top <= ${article}.clientHeight / 3;
    })()`;
    await evaluate(`${nextScan}.click()`);
    await waitFor(`${scanPage} === '2 / 2' && ${visibleScan} && ${textAtReadingPosition(secondText)}`);
    assert.equal(await evaluate(`${scanImage}.src`), secondImageSrc);
    assert.ok(await evaluate(panesStayPut), 'choosing the next image only moves the right text to its matching section');
    const dialog = "document.querySelector('dialog[open]')";
    const dialogImage = `${dialog}?.querySelector('img')`;
    const zoomControls = `${dialog}?.querySelector('[data-article-zoom-controls]')`;
    const zoomButton = label => `${zoomControls}.querySelector('button[aria-label="${label}"]')`;
    const animationsSettled = `${dialog}.getAnimations({ subtree: true }).every(animation => !animation.pending && animation.playState !== 'running')`;
    const sampleImageMotion = action => evaluate(`(async () => {
      ${action};
      const frames = [];
      for (let frame = 0; frame < 12; frame++) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        const rect = ${dialogImage}?.getBoundingClientRect();
        if (rect?.width && rect.height) frames.push({ width: rect.width, height: rect.height });
      }
      return frames;
    })()`);
    const previewRatio = await evaluate(`${scanImage}.naturalWidth / ${scanImage}.naturalHeight`);
    const readingPositionBeforeZoom = await evaluate(`${article}.scrollTop`);
    const scanPositionBeforeZoom = await evaluate(`${scanImageLink}.getBoundingClientRect().toJSON()`);
    const openingFrames = await sampleImageMotion(`${scanImageLink}.click()`);
    await waitFor(`${dialogImage}?.naturalWidth > 0 && !!${zoomControls} && ${animationsSettled}`);
    const fitted = await evaluate(`${dialogImage}.getBoundingClientRect().toJSON()`);

    await evaluate(`${zoomButton('放大')}.click()`);
    await waitFor(`${zoomControls}.textContent.trim() === '150%'`);
    await evaluate(`${zoomButton('放大')}.click()`);
    await waitFor(`${zoomControls}.textContent.trim() === '200%' && ${animationsSettled}`);
    const enlarged = await evaluate(`${dialogImage}.getBoundingClientRect().toJSON()`);
    const shrinkingFrames = await sampleImageMotion(`
      ${zoomButton('缩小')}.click();
      await new Promise(resolve => requestAnimationFrame(resolve));
      ${zoomButton('缩小')}.click()
    `);
    await waitFor(`${zoomControls}.textContent.trim() === '100%' && ${animationsSettled}`);
    const shrunk = await evaluate(`${dialogImage}.getBoundingClientRect().toJSON()`);
    const closingFrames = await sampleImageMotion(`${dialog}.querySelector('button[aria-label="关闭图片"]').click()`);
    await waitFor(`!${dialog} && document.activeElement === ${scanImageLink}`);

    const keepsImageRatio = frame => Math.abs(frame.width - frame.height * previewRatio) < 2;
    assert.deepEqual({
      openingKeepsRatio: openingFrames.length > 0 && openingFrames.every(keepsImageRatio),
      resizingShowsIntermediateFrames: shrinkingFrames.some(({ width }) => width > shrunk.width + 2 && width < enlarged.width - 2),
      resizingKeepsRatio: shrinkingFrames.length > 0 && shrinkingFrames.every(keepsImageRatio) && keepsImageRatio(shrunk),
      returnsToFitSize: Math.abs(fitted.width - shrunk.width) < 2 && Math.abs(fitted.height - shrunk.height) < 2,
      closingKeepsRatio: closingFrames.length > 0 && closingFrames.every(keepsImageRatio),
    }, {
      openingKeepsRatio: true,
      resizingShowsIntermediateFrames: true,
      resizingKeepsRatio: true,
      returnsToFitSize: true,
      closingKeepsRatio: true,
    });
    assert.deepEqual(await evaluate(`${scanImageLink}.getBoundingClientRect().toJSON()`), scanPositionBeforeZoom);
    assert.equal(await evaluate(`${article}.scrollTop`), readingPositionBeforeZoom, 'zooming and closing do not change the reading position');
    assert.ok(await evaluate(panesStayPut), 'zooming and closing do not move the reading columns');

    const imageCenter = selector => evaluate(`(() => {
      const rect = ${selector}.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`);
    const clickAt = async point => {
      await call('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 });
      await call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 });
    };
    const wheelOnImage = async deltaY => {
      const point = await imageCenter(dialogImage);
      await call('Input.dispatchMouseEvent', { type: 'mouseWheel', ...point, deltaX: 0, deltaY });
    };
    const zoomPercentage = `Number.parseInt(${zoomControls}?.textContent.trim() ?? '', 10)`;
    await clickAt(await imageCenter(scanImage));
    await waitFor(`${dialogImage}?.naturalWidth > 0 && ${zoomPercentage} === 100 && ${animationsSettled}`);
    await wheelOnImage(120);
    await waitFor(`!!${dialog} && ${zoomPercentage} === 100 && ${animationsSettled}`);
    await wheelOnImage(-120);
    await waitFor(`${zoomPercentage} > 100 && ${animationsSettled}`);
    await wheelOnImage(120);
    await waitFor(`!!${dialog} && ${zoomPercentage} === 100 && ${animationsSettled}`);
    await wheelOnImage(-120);
    await waitFor(`${zoomPercentage} > 100 && ${animationsSettled}`);

    const dragStart = await imageCenter(dialogImage);
    const dragEnd = { x: dragStart.x + 36, y: dragStart.y + 12 };
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', ...dragStart, button: 'left', buttons: 1, clickCount: 1 });
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...dragEnd, buttons: 1 });
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...dragEnd, button: 'left', buttons: 0, clickCount: 1 });
    await waitFor(`!!${dialog} && ${zoomPercentage} > 100 && ${animationsSettled}`);

    await clickAt(await imageCenter(dialogImage));
    await waitFor(`!${dialog} && document.activeElement === ${scanImageLink}`);
    assert.equal(await evaluate(`${scanImage}.src`), secondImageSrc, 'clicking the enlarged image returns to the same scan');
    assert.equal(await evaluate(`${article}.scrollTop`), readingPositionBeforeZoom, 'the wheel and clicks leave the matching passage in place');
    assert.ok(await evaluate(panesStayPut), 'returning from the enlarged image leaves the reading columns in place');

    await evaluate(`${previousScan}.click()`);
    await waitFor(`${scanPage} === '1 / 2' && ${scanImage}?.src === ${JSON.stringify(firstImageSrc)} && ${textAtReadingPosition(firstText)}`);
    assert.ok(await evaluate(panesStayPut), 'choosing the previous image only moves the right text to its matching section');

    const scanVisible = `${scanVisibility}?.getAttribute('aria-expanded') === 'true'
      && ${scanVisibility}?.getAttribute('aria-label') === '隐藏原书影像'
      && ${scan}?.getClientRects().length > 0`;
    const scanHidden = `${scanVisibility}?.getAttribute('aria-expanded') === 'false'
      && ${scanVisibility}?.getAttribute('aria-label') === '显示原书影像'
      && !${scan}?.getClientRects().length`;
    await waitFor(`${scanVisible} && ${scanVisibility}?.getClientRects().length > 0`);
    assert.ok(await evaluate(`(() => {
      const target = document.getElementById(${scanVisibility}.getAttribute('aria-controls'));
      return target && (target.contains(${scan}) || ${scan}.contains(target));
    })()`), 'the directory-heading control identifies the desktop scan pane');

    const articleWidth = `${article}.getBoundingClientRect().width`;
    const narrowWidth = await evaluate(articleWidth);
    await evaluate(`(() => {
      const pane = ${article};
      const paragraphs = [...pane.querySelectorAll('#published-book-body p')];
      const readingParagraph = paragraphs.filter(paragraph => paragraph.textContent.includes('右栏滚动，影像保持不动'))[8];
      readingParagraph.setAttribute('data-test-reading-position', '');
      const paragraphBounds = readingParagraph.getBoundingClientRect();
      pane.scrollTo({ top: pane.scrollTop + paragraphBounds.top - pane.getBoundingClientRect().top + paragraphBounds.height / 2 - 24, behavior: 'instant' });
    })()`);
    const sameParagraphAtReadingLine = `(() => {
      const line = ${article}.getBoundingClientRect().top + 24;
      const paragraph = ${article}.querySelector('[data-test-reading-position]').getBoundingClientRect();
      return paragraph.top <= line && paragraph.bottom >= line;
    })()`;
    await waitFor(sameParagraphAtReadingLine);
    await evaluate(`${scanVisibility}.click()`);
    await waitFor(`${scanHidden} && ${articleWidth} > ${narrowWidth} + 20 && ${sameParagraphAtReadingLine}`);
    assert.ok(await evaluate(`scrollY === ${startingPosition.document}
      && Math.abs(${directory}.closest('nav').getBoundingClientRect().top - ${startingPosition.directory}) < 1`), 'hiding the scan expands the text in place');
    await evaluate(`${scanVisibility}.click()`);
    await waitFor(`${scanVisible} && Math.abs(${articleWidth} - ${narrowWidth}) < 1 && ${sameParagraphAtReadingLine}`);
    assert.ok(await evaluate(panesStayPut), 'restoring the scan keeps the document, directory and reading position in place');

    continuationRequests.length = 0;
    await call('Page.navigate', { url: preview.origin + chapterWithScans });
    await waitFor(`${scanPage} === '1 / 1' && !${secondText} && !${nextScan}.disabled`);
    await evaluate(`${nextScan}.click()`);
    await waitFor(`${scanPage} === '2 / 2' && ${visibleScan} && ${textAtReadingPosition(secondText)}`);
    assert.deepEqual(continuationRequests, [['yingshi', 1]], 'the scan control loads one adjacent fragment');
    await evaluate(`(() => {
      const original = window.fetch;
      const gate = new Promise(resolve => { window.releaseScanRequest = resolve; });
      window.fetch = async (input, init) => {
        if (String(input).includes('view=book-part')) await gate;
        return original.call(window, input, init);
      };
    })()`);
    await evaluate(`${nextScan}.click()`);
    await waitFor(`${previousScan}.disabled && ${nextScan}.disabled`);
    await evaluate('window.releaseScanRequest()');
    const partThree = `document.querySelector('#published-book-body [data-book-part="2"]')`;
    const partFour = `document.querySelector('#published-book-body [data-book-part="3"]')`;
    await waitFor(`!!${partThree} && !${nextScan}.disabled`);
    assert.equal(await evaluate(`!${partFour} && ${scanPage} === '2 / 2' && ${textAtReadingPosition(secondText)}`), true);
    assert.deepEqual(continuationRequests, [['yingshi', 1], ['yingshi', 2]], 'a fragment without another scan does not trigger a whole-chapter search');

    await evaluate(`${article}.querySelector('[data-book-continue="later"]').click()`);
    await waitFor(`!!${figureText} && ${scanPage} === '2 / 3' && ${visibleScan}`);
    assert.deepEqual(continuationRequests, [['yingshi', 1], ['yingshi', 2], ['yingshi', 3]], 'the illustration loads with its corresponding chapter fragment');
    assert.equal(await evaluate(rightImages), 0, 'loading an ordinary illustration does not insert an image element in the right column');

    await evaluate(scrollToText(figureText));
    await waitFor(`${scanPage} === '3 / 3' && ${visibleScan} && ${textAtReadingPosition(figureText)}`);
    const figureImageSrc = await evaluate(`${scanImage}.src`);
    assert.notEqual(figureImageSrc, firstImageSrc);
    assert.notEqual(figureImageSrc, secondImageSrc);
    assert.equal(await evaluate(`${scanImage}.alt`), '独立正文插图');
    assert.equal(await evaluate(rightImages), 0, 'the illustration at the matching passage appears only in the middle pane');
    assert.ok(await evaluate(panesStayPut), 'the middle illustration replaces the scan without moving either adjacent column or the document');

    await evaluate(scrollToSecondText);
    await waitFor(`${scanPage} === '2 / 3' && ${visibleScan} && ${scanImage}.src === ${JSON.stringify(secondImageSrc)}`);
    await evaluate(`${article}.scrollTo({ top: 0, behavior: 'instant' })`);
    await waitFor(`${scanPage} === '1 / 3' && ${visibleScan} && ${scanImage}.src === ${JSON.stringify(firstImageSrc)}`);

    await evaluate(`${scanVisibility}.click()`);
    await waitFor(scanHidden);
    await evaluate(`${article}.scrollTo({ top: ${article}.scrollHeight, behavior: 'instant' })`);
    const endOfText = `${article}.scrollTop > 0 && ${article}.scrollHeight - ${article}.clientHeight - ${article}.scrollTop <= 1`;
    const reachedFigureText = `${figureText}.getBoundingClientRect().top < ${article}.getBoundingClientRect().bottom`;
    await waitFor(`${reachedFigureText} && ${endOfText}`);
    await evaluate(`${scanVisibility}.click()`);
    await waitFor(`${scanVisible} && ${scanPage} === '3 / 3' && ${visibleScan} && ${reachedFigureText} && ${endOfText}`);
    assert.equal(await evaluate(`${scanImage}.src`), figureImageSrc, 'restoring the scan shows the illustration reached while reading with it hidden');
    assert.ok(await evaluate(panesStayPut), 'restoring the current scan leaves the document and the other columns in place');

    const chapterAddress = JSON.stringify(chapter);
    const scanChapterAddress = JSON.stringify(chapterWithScans);
    const selectChapter = address => `[...${directory}.querySelectorAll('a')].find(link => link.getAttribute('href') === ${address}).click()`;
    await evaluate(scrollToSecondText);
    await waitFor(`${article}.scrollTop > 100`);
    await evaluate(selectChapter(chapterAddress));
    await waitFor(`location.pathname === ${chapterAddress} && !!${original} && ${article}.scrollTop === 0 && scrollY === 0`);
    await evaluate(selectChapter(scanChapterAddress));
    await waitFor(`location.pathname === ${scanChapterAddress} && !!${firstText} && ${article}.scrollTop === 0 && scrollY === 0`);

    const pairedChapter = '/resources/local-zhuangzi/yingshi-pair';
    const pairedText = `${article}?.querySelector('[data-book-block="local-scan-pair-text"]')`;
    await call('Page.navigate', { url: preview.origin + pairedChapter });
    await waitFor(`location.pathname === ${JSON.stringify(pairedChapter)} && !!${pairedText} && ${scanPage} === '1 / 2' && ${visibleScan}`);
    assert.deepEqual(await evaluate(`[...${article}.querySelectorAll('[data-classical-scan-start]')].map(anchor => anchor.dataset.classicalScanAnchor)`), ['0'], 'the two images have one shared text position');
    const firstPairedImage = await evaluate(`${scanImage}.src`);
    await evaluate(`${nextScan}.click()`);
    await waitFor(`${scanPage} === '2 / 2' && ${visibleScan} && ${textAtReadingPosition(pairedText)}`);
    const secondPairedImage = await evaluate(`${scanImage}.src`);
    const pairedScrollTop = await evaluate(`${article}.scrollTop`);
    const pairedImageHref = await evaluate(`${scanImageLink}.getAttribute('href')`);
    assert.notEqual(secondPairedImage, firstPairedImage);

    await evaluate(`${scanImageLink}.click()`);
    await waitFor(`${dialogImage}?.naturalWidth > 0 && !!${zoomControls}`);
    const initialPaneWidth = await evaluate(`${article}.clientWidth`);
    await evaluate(`(() => {
      const workspace = ${grid};
      workspace.style.inlineSize = (workspace.clientWidth - 20) + 'px';
    })()`);
    await waitFor(`${article}.clientWidth < ${initialPaneWidth}`);
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))))');
    assert.equal(await evaluate(scanPage), '2 / 2', 'a resize preserves the manually selected second image for the passage');
    assert.equal(await evaluate(`${scanImage}.src`), secondPairedImage);
    assert.equal(await evaluate(`${article}.scrollTop`), pairedScrollTop);
    assert.ok(await evaluate(`!!${dialog} && (${dialogImage}.getAttribute('src') === ${JSON.stringify(pairedImageHref)} || ${dialogImage}.src === ${JSON.stringify(secondPairedImage)})`), 'the same image remains open in the zoom dialog after the resize');
  });
});
