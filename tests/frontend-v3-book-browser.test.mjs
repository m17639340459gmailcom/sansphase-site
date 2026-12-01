import assert from 'node:assert/strict';
import test from 'node:test';
import { createFrontendIntegrationPreview } from '../scripts/preview-frontend-integration.ts';
import { evaluateInWebGLBrowser } from './helpers/webgl-browser.mjs';

const build = process.env.SANSPHASE_TEST_V3_BUILD;
const browser = process.env.SANSPHASE_UI_TEST_BROWSER;

test('V3 preserves bookmarks, follows book subsections and offers author contact at the VIP gate', { skip: !build || !browser, timeout: 90000 }, async t => {
  const preview = await createFrontendIntegrationPreview({ frontend: 'v3', port: 0, buildAssets: false, v3AppDirectory: build });
  t.after(preview.close);
  const slug = preview.fixtures.slugs.vipBook;
  const overview = `/en/resources/${slug}`;
  const chapter = `${overview}/local-two`;
  const media = `/api/media/${preview.fixtures.vipIllustrationId}?view=content`;
  async function login(email) {
    const signed = await fetch(`${preview.origin}/api/reader/login`, {
      method: 'POST',
      headers: { Origin: preview.origin, 'Content-Type': 'application/json', 'X-Reader-Request': '1' },
      body: JSON.stringify({ email, password: 'DemoLogin2026!' }),
    });
    assert.equal(signed.status, 200);
    const session = signed.headers.get('set-cookie')?.split(';')[0];
    assert.ok(session);
    return session;
  }
  const cookie = await login('vip@example.test');
  const ordinaryCookie = await login('reader@example.test');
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
    async function installCookie(session) {
      const separator = session.indexOf('=');
      const installed = await call('Network.setCookie', { url: preview.origin, name: session.slice(0, separator), value: session.slice(separator + 1), httpOnly: true, sameSite: 'Strict' });
      assert.equal(installed.success, true);
    }
    await call('Emulation.setDeviceMetricsOverride', { width: 1100, height: 650, deviceScaleFactor: 1, mobile: false });
    await installCookie(ordinaryCookie);
    await call('Page.navigate', { url: preview.origin + '/resources' });
    const search = "document.querySelector('#resource-shelf input[type=search]')";
    const select = "document.querySelector('#resource-shelf select')";
    const guide = `document.querySelector('#resource-shelf a[href="/resources/articles/${preview.fixtures.slugs.resource}"]')`;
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
    await waitFor(`${search}?.value === 'GitHub 创建仓库' && !!${guide} && document.querySelector('#resource-shelf [role=status]').textContent.trim() === '共 0 本'`);
    await call('Input.insertText', { text: ' 无对应的教程' });
    await waitFor(`!${guide}`);

    await installCookie(cookie);
    await call('Page.navigate', { url: `${preview.origin}/__local-test` });
    await waitFor(`location.origin === ${JSON.stringify(preview.origin)} && location.pathname === '/__local-test' && !!document.querySelector('h1')`);
    await evaluate(`localStorage.setItem('sansphase-book-reading-v1', ${JSON.stringify(previous)})`);
    const snapshots = `(JSON.parse(localStorage.getItem('sansphase-book-reading-v1'))[${JSON.stringify(recordId)}])`;
    await call('Page.navigate', { url: preview.origin + overview });
    await waitFor(`location.pathname === ${JSON.stringify(overview)} && [...document.links].some(link => link.textContent === 'Continue reading')`);
    assert.equal(await evaluate(`[...document.querySelectorAll('article summary')].some(summary => summary.textContent.trim() === 'Bookmarks')`), true);
    assert.equal(await evaluate(`[...document.links].find(link => link.textContent === 'Continue reading').getAttribute('href')`), `${chapter}?block=local-heading-two&offset=0`);
    await evaluate(`[...document.links].find(link => link.textContent === 'Continue reading').click()`);
    await waitFor(`location.pathname === ${JSON.stringify(chapter)} && location.search.includes('block=local-heading-two') && !!document.querySelector('#published-book-body img[role="button"]')`);
    await waitFor(`!!document.querySelector('nav a[href$="?block=local-heading-two&offset=0"]')`);

    await evaluate(`(() => {
      const image = document.querySelector('#published-book-body img[role="button"]');
      image.focus();
      image.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    })()`);
    await waitFor(`document.querySelector('dialog[open] img')?.getAttribute('src') === ${JSON.stringify(media)}`);
    await evaluate(`document.querySelector('dialog[open]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    assert.equal(await evaluate(`document.querySelector('dialog[open]') === null && document.activeElement === document.querySelector('#published-book-body img[role="button"]')`), true);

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

    const shortChapter = `${chineseOverview}/local-two`;
    await call('Page.navigate', { url: preview.origin + shortChapter });
    await waitFor(`location.pathname === ${JSON.stringify(shortChapter)} && !!document.querySelector('[data-book-directory]')`);
    const shortDirectory = await evaluate(`(() => {
      const pane = document.querySelector('[data-book-directory]');
      scrollTo({ top: 240, behavior: 'instant' });
      const frame = pane.getBoundingClientRect();
      return { x: frame.left + 10, y: frame.top + 20, short: pane.scrollHeight === pane.clientHeight, scrollY };
    })()`);
    assert.equal(shortDirectory.short, true, 'the short directory has no internal overflow');
    await call('Input.dispatchMouseEvent', { type: 'mouseWheel', x: shortDirectory.x, y: shortDirectory.y, deltaX: 0, deltaY: 95 });
    await waitFor(`scrollY > ${shortDirectory.scrollY}`);

    const publicChapter = `/resources/${preview.fixtures.slugs.publicBook}/local-one`;
    await call('Emulation.setDeviceMetricsOverride', { width: 1100, height: 450, deviceScaleFactor: 1, mobile: false });
    await call('Page.navigate', { url: preview.origin + publicChapter });
    const firstSection = `document.querySelector('#published-book-body [data-book-block="local-toc-1"] h3')`;
    const lastSection = `document.querySelector('#published-book-body [data-book-block="local-toc-12"] h3')`;
    await waitFor(`location.pathname === ${JSON.stringify(publicChapter)} && !!${firstSection} && !!${lastSection}`);
    assert.equal(await evaluate(`${firstSection}.closest('[data-book-part]').dataset.bookPart`), '0');
    assert.ok(await evaluate(`Number(${lastSection}.closest('[data-book-part]').dataset.bookPart) > 0`), 'the whole chapter includes later source fragments');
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
    assert.ok(await evaluate(`${chapterNav}.getBoundingClientRect().bottom <= innerHeight`), 'sticky directory fits in the viewport');
    await waitFor(`${currentLink}?.getAttribute('href').endsWith('?block=local-toc-2&offset=0')`);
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
    assert.ok(await evaluate(`!!${firstSection} && !!${lastSection}`), 'a subsection link keeps the chapter complete');

    await call('Page.navigate', { url: `${preview.origin}${publicChapter}?part=2` });
    const secondPartStart = `document.querySelector('#published-book-body [data-book-part="1"] [data-book-block]')`;
    await waitFor(`location.search === '?part=2' && Math.abs(${secondPartStart}?.getBoundingClientRect().top - 150) < 12`);
    assert.ok(await evaluate(`!!${firstSection} && !!${lastSection}`), 'a legacy part link positions the same full chapter');
    const paragraphGap = await evaluate(`getComputedStyle(${firstSection}.closest('[data-book-block]')).marginTop`);
    assert.ok(Number.parseFloat(paragraphGap) > 0, 'the reader retains spacing between its paragraphs');
    assert.equal(await evaluate(`getComputedStyle(${secondPartStart}).marginTop`), paragraphGap, 'spacing is consistent across source fragments');
    await evaluate(`[...document.querySelectorAll('article button')].find(button => button.textContent.trim() === '添加或取消当前位置的书签').click()`);
    const publicSnapshots = `JSON.parse(localStorage.getItem('sansphase-book-reading-v1'))?.[${JSON.stringify(publicRecordId)}]`;
    await waitFor(`${publicSnapshots}?.bookmarks.some(mark => mark.chapter === 'local-one' && mark.part === 1)`);

    await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 740, deviceScaleFactor: 1, mobile: true });
    await waitFor(`getComputedStyle(${chapterNav}).position === 'static' && getComputedStyle(document.querySelector('[data-book-directory]')).overflowY === 'visible'`);

    await installCookie(ordinaryCookie);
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
