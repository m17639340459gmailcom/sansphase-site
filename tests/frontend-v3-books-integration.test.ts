import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { DomUtils, parseDocument } from 'htmlparser2';
import { createFrontendIntegrationPreview } from '../scripts/preview-frontend-integration.ts';

const builtV3 = process.env.SANSPHASE_TEST_V3_BUILD;
const localVipContact = 'https://wpa.qq.com/msgrd?v=3&amp;uin=000000000&amp;site=local-preview';

function assertVipContact(html: string, uid: string, returnPath: string) {
  assert.match(html, /<\w+\b[^>]*\bdata-book-vip-access(?:\s|=|>)/);
  const contact = html.match(/<a\b[^>]*\bdata-vip-contact(?=[\s=>])[^>]*>/)?.[0];
  assert.ok(contact, 'the membership panel provides a direct author contact');
  assert.ok(contact.includes(`href="${localVipContact}"`));
  assert.match(contact, /\btarget="_blank"/);
  assert.match(contact, /\brel="(?:[^" ]+ )*noreferrer(?: [^" ]+)*"/);
  assert.match(html, /<button\b[^>]*\bdata-vip-copy-uid(?:\s|=|>)/);
  assert.match(html, new RegExp(`\\b${uid}\\b`));
  const refresh = html.match(/<a\b[^>]*\bdata-vip-refresh(?=[\s=>])[^>]*>/)?.[0];
  assert.ok(refresh?.includes(`href="${returnPath}"`), 'refresh keeps the reader on the requested chapter');
}

test('V3 resource centre uses existing chapter, reader and VIP permissions', { skip: !builtV3, timeout: 240000 }, async t => {
  const preview = await createFrontendIntegrationPreview({ frontend: 'v3', port: 0, buildAssets: false, v3AppDirectory: builtV3 });
  t.after(preview.close);

  const get = (path: string, cookie = '') => fetch(preview.origin + path, {
    headers: { Cookie: cookie }, signal: AbortSignal.timeout(15000),
  });
  async function page(path: string, cookie = '', status = 200) {
    const response = await get(path, cookie);
    assert.equal(response.status, status, `${path} ${preview.diagnostics()}`);
    assert.match(response.headers.get('cache-control') ?? '', /no-store|no-cache/);
    return response.text();
  }
  async function login(email: string, kind: 'reader' | 'author' = 'reader') {
    const response = await fetch(`${preview.origin}/api/${kind}/login`, {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { Origin: preview.origin, 'Content-Type': 'application/json', [kind === 'reader' ? 'X-Reader-Request' : 'X-Author-Request']: '1' },
      body: JSON.stringify({ email, password: 'DemoLogin2026!' }),
    });
    assert.equal(response.status, 200);
    const header = response.headers.get('set-cookie');
    assert.ok(header);
    return header.split(';')[0];
  }

  const { publicBook, vipBook, trialBook } = preview.fixtures.slugs;
  const vipChapter = `/resources/${vipBook}/local-two`;
  const ordinaryChapter = `/resources/${publicBook}/local-three`;
  const vipDownload = `/api/media/${preview.fixtures.vipFileId}?download=1`;
  const vipIllustration = `/api/media/${preview.fixtures.vipIllustrationId}?view=content`;
  const trialStart = `/resources/${trialBook}/trial-one`;
  const trialContinuation = `/resources/${trialBook}/trial-two`;
  const trialIllustration = `/api/media/${preview.fixtures.trialIllustrationId}?view=content`;
  const lockedIllustration = `/api/media/${preview.fixtures.trialLockedIllustrationId}?view=content`;
  const trialQuery = `kind=resource-center&id=${trialBook}&public=1`;
  const privateTrialContent = /LOCAL TRIAL (?:PRIVATE|THIRD PRIVATE)/;
  const guest = await page(`/en${vipChapter}`);
  assert.ok(guest.includes(`href="/en/account?return=${encodeURIComponent(`/en${vipChapter}`)}"`));
  assert.doesNotMatch(guest, /LOCAL VIP CHAPTER TWO/);
  assert.doesNotMatch(guest, /<header data-article-heading/);
  assert.doesNotMatch(guest, /data-vip-copy-uid|\b98000[13]\b/);
  const guestTrial = await page(`/en${trialStart}`);
  assert.ok(guestTrial.includes(`href="/en/account?return=${encodeURIComponent(`/en${trialStart}`)}"`));
  assert.doesNotMatch(guestTrial, /LOCAL TRIAL OPEN TEXT/);
  assert.equal((await get(trialIllustration)).status, 404);

  const ordinaryCookie = await login('reader@example.test');
  const expiredCookie = await login('expired@example.test');
  for (const [cookie, uid] of [[ordinaryCookie, '980001'], [expiredCookie, '980003']] as const) {
    const shelf = await page('/resources', cookie);
    assert.ok(shelf.includes(`/resources/${publicBook}`));
    assert.ok(shelf.includes(`/resources/${vipBook}`));
    assert.match(shelf, /aria-label="主分类"/);
    assert.match(shelf, />AI<span/);
    assert.match(shelf, />古籍<span/);
    assert.doesNotMatch(shelf, /aria-label="子分类"|西方哲学|bookSubcategory/);
    const ordinary = await page(ordinaryChapter, cookie);
    assert.match(ordinary, /LOCAL PUBLIC CHAPTER THREE/);
    assert.match(ordinary, /LOCAL CHAPTER CONTINUATION 1\b/);
    assert.doesNotMatch(ordinary, /LOCAL CHAPTER CONTINUATION 13\b/);
    assert.match(ordinary, /data-book-continue="later"/);
    assert.doesNotMatch(ordinary, /章节内翻页|href="[^"\n]*\?part=/);
    const legacy = await page(`${ordinaryChapter}?part=2`, cookie);
    assert.match(legacy, /LOCAL CHAPTER CONTINUATION 13\b/);
    assert.doesNotMatch(legacy, /LOCAL PUBLIC CHAPTER THREE/);
    assert.match(legacy, /data-book-continue="earlier"/);
    const locked = await page(vipChapter, cookie);
    assertVipContact(locked, uid, vipChapter);
    assert.doesNotMatch(locked, /LOCAL VIP CHAPTER TWO/);
    assert.ok(!locked.includes(vipDownload));
    assert.equal((await get(vipDownload, cookie)).status, 404);
    assert.equal((await get(vipIllustration, cookie)).status, 404);

    assert.ok(shelf.includes(`/resources/${trialBook}`));
    assert.match(shelf, /可试读/);
    const trial = await page(trialStart, cookie);
    assert.match(trial, /LOCAL TRIAL OPEN TEXT/);
    assert.ok(trial.includes(`href="${trialContinuation}"`));
    assert.match(trial, /下一章 · VIP/);
    assert.doesNotMatch(trial, privateTrialContent);
    assert.ok(!trial.includes(vipDownload));
    const trialLock = await page(trialContinuation, cookie);
    assert.match(trialLock, /data-book-chapter-locked/);
    assertVipContact(trialLock, uid, trialContinuation);
    assert.ok(trialLock.includes(`href="${trialStart}"`));
    assert.doesNotMatch(trialLock, privateTrialContent);
    assert.ok(!trialLock.includes(lockedIllustration) && !trialLock.includes(vipDownload));
    const detailResponse = await get(`/api/content?view=detail&${trialQuery}`, cookie);
    assert.equal(detailResponse.status, 200);
    const detail = await detailResponse.json();
    assert.equal(detail.item.trialChapterCount, 1);
    assert.equal(detail.item.book.chapters.length, 3);
    assert.deepEqual(detail.item.book.chapters[1], {
      id: 'trial-two', title: '第二章 · 正式篇', requiresVip: true, locked: true, parts: 0, headings: [],
    });
    assert.doesNotMatch(JSON.stringify(detail), privateTrialContent);
    for (const chapter of ['trial-two', 'trial-three']) {
      const direct = await get(`/api/content?view=book-part&${trialQuery}&chapter=${chapter}`, cookie);
      assert.equal(direct.status, 403);
      assert.equal((await direct.json()).code, 'VIP_REQUIRED');
    }
    assert.equal((await get(trialIllustration, cookie)).status, 200);
    assert.equal((await get(lockedIllustration, cookie)).status, 404);
  }

  const ownerCookie = await login('owner@example.test', 'author');
  const vipCookie = await login('vip@example.test');
  for (const cookie of [vipCookie, ownerCookie]) {
    const chapter = await page(vipChapter, cookie);
    assert.match(chapter, /LOCAL VIP CHAPTER TWO/);
    assert.doesNotMatch(chapter, /data-book-vip-access/);
    const heading = chapter.match(/<header data-article-heading[^>]*>(.*?)<\/header>/s)?.[1] ?? '';
    assert.doesNotMatch(heading, /data-article-cover|<img\b/, 'the classical reading column begins with text');
    assert.match(heading, /data-article-context.*本地联调 · VIP 阅读测试.*目录第 2 项.*本书发布于/s);
    assert.match(heading, /data-article-duration[^>]*>阅读约 \d+ 分钟/);
    const overview = await page(`/resources/${vipBook}`, cookie);
    assert.ok(overview.includes(`href="${vipChapter}"`));
    assert.ok(overview.includes(vipDownload));
    const response = await get(vipDownload, cookie);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /LOCAL VIP INTEGRATION FIXTURE/);
    assert.equal((await get(vipIllustration, cookie)).status, 200);
    await page(`${vipChapter}?part=2`, cookie, 404);
    await page('/resources/local-book-draft', cookie, 404);
    const continuation = await page(trialContinuation, cookie);
    assert.match(continuation, /LOCAL TRIAL PRIVATE TEXT/);
    assert.match(continuation, /LOCAL TRIAL PRIVATE HEADING/);
    assert.doesNotMatch(continuation, /data-book-chapter-locked|data-book-vip-access/);
    assert.equal((await get(lockedIllustration, cookie)).status, 200);
  }

  assert.doesNotMatch(await page(vipChapter), /LOCAL VIP CHAPTER TWO|data-vip-copy-uid|\b98000[13]\b/, 'authenticated HTML must not leak on a later guest request');
  const guestContinuation = await page(trialContinuation);
  assert.doesNotMatch(guestContinuation, privateTrialContent, 'trial locks must hold after privileged requests');
  assert.doesNotMatch(guestContinuation, /data-vip-copy-uid|\b98000[13]\b/);

  const ownerHeaders = { Cookie: ownerCookie, Origin: preview.origin, 'X-Author-Request': '1', 'Content-Type': 'application/json' };
  const libraryPath = '/api/author/content/resource-center';
  async function write(path: string, body: object, method = 'POST') {
    const response = await fetch(preview.origin + path, {
      method, headers: ownerHeaders, body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
    });
    const data = await response.json();
    assert.equal(response.status, 200, JSON.stringify(data));
    return data;
  }

  await t.test('author shelf changes reach the reader shelf without moving the guide into book data', async () => {
    const guidePath = `/resources/articles/${preview.fixtures.slugs.resource}`;
    const initial = await get(`${libraryPath}?view=library`, ownerCookie);
    assert.equal(initial.status, 200);
    const { books, guide } = await initial.json() as {
      books: { id: string; category: string; updatedAt: string }[];
      guide: { id: string; title: string; status: string };
    };
    assert.equal(guide.status, 'published');
    assert.ok(books.every(book => book.id !== guide.id));
    const book = books.find(candidate => candidate.category === 'AI');
    assert.ok(book);
    await write(`${libraryPath}/library`, { operation: 'add-category', name: '文学' });
    await write(`${libraryPath}/library`, { operation: 'add-subcategory', category: '文学', name: '随笔' });
    await write(`${libraryPath}/${book.id}?view=classification`, {
      category: '文学', subcategory: '随笔', expectedUpdated: book.updatedAt,
    }, 'PATCH');
    const initialIds = books.map(({ id }) => id);
    const newIds = [...initialIds].reverse();
    const saved = await write(`${libraryPath}/reorder`, { ids: newIds, expectedIds: initialIds });
    assert.deepEqual(saved.ids, newIds);

    const updatedShelf = await page('/resources', ordinaryCookie);
    assert.match(updatedShelf, />文学<span/);
    assert.ok(updatedShelf.includes(`href="${guidePath}"`));
    const readerList = await get('/api/content?view=list&kind=resource-center', ordinaryCookie);
    assert.equal(readerList.status, 200);
    const catalogue = await readerList.json();
    assert.ok(catalogue.bookCategories.some((entry: { name: string; children: string[] }) =>
      entry.name === '文学' && entry.children.includes('随笔')));
    assert.deepEqual(catalogue.items.map((entry: { recordId: string }) => entry.recordId),
      newIds.filter(id => catalogue.items.some((entry: { recordId: string }) => entry.recordId === id)));
    assert.ok(catalogue.items.some((entry: { recordId: string; category: string; subcategory: string }) =>
      entry.recordId === book.id && entry.category === '文学' && entry.subcategory === '随笔'));
  });

  await t.test('author-uploaded classical scans match the draft and published reading layouts and chapter access', async () => {
    const image = await readFile(new URL('../public/apple-touch-icon.png', import.meta.url));
    async function upload(filename: string) {
      const body = new FormData();
      body.set('file', new Blob([new Uint8Array(image)], { type: 'image/png' }), filename);
      const response = await fetch(`${preview.origin}/api/author/upload`, {
        method: 'POST', headers: { Cookie: ownerCookie, Origin: preview.origin, 'X-Author-Request': '1' },
        body, signal: AbortSignal.timeout(15000),
      });
      assert.equal(response.status, 200);
      const media = await response.json() as { id: string; url: string };
      assert.ok(media.id);
      assert.equal(media.url, `/api/author/media/${media.id}`);
      return media;
    }

    const trialScan = await upload('classical-trial-scan.png');
    const privateScan = await upload('classical-private-scan.png');
    const illustration = await upload('classical-body-illustration.png');
    assert.equal(new Set([trialScan.id, privateScan.id, illustration.id]).size, 3);
    const originalText = '河上觀書，辨其文義。';
    const explanationText = '這一段說明試讀本的含義。';
    const privateText = '古籍正式章節私有文字。';
    const manyScanOriginal = '同一段原文之前附有十三頁影印。';
    const manyScanCommentary = '第一段解读应随篇首正文一同显示。';
    const deepContinuation = '第三个分片留到读者继续阅读。';
    const slug = 'author-classical-preview';
    const resource = `/resources/${slug}`;
    const details = {
      title: '作者工作台古籍試讀', slug, category: '古籍', vip_only: true, trial_chapter_count: 1,
      body: [
        '<section data-book-chapter="open" data-book-title="試讀章">',
        `<img data-book-role="scan" src="${trialScan.url}" alt="試讀影像">`,
        `<p data-book-role="original">${originalText}</p>`,
        `<p data-book-role="commentary">${explanationText}</p>`,
        `<img src="${illustration.url}" alt="正文插圖">`,
        '</section>',
        '<section data-book-chapter="locked" data-book-title="正式章">',
        `<img data-book-role="scan" src="${privateScan.url}" alt="正式章影像">`,
        `<p data-book-role="original">${privateText}</p>`,
        '</section>',
        '<section data-book-chapter="many-scans" data-book-title="多圖篇">',
        ...Array.from({ length: 13 }, (_, index) =>
          `<figure><img data-book-role="scan" src="${privateScan.url}" alt="影印第${index + 1}頁"><figcaption>异版参考书影第${index + 1}页</figcaption></figure>`),
        `<p data-book-role="original" data-book-block="many-scans-original">${manyScanOriginal}</p>`,
        `<p data-book-role="commentary">${manyScanCommentary}</p>`,
        ...Array.from({ length: 12 }, (_, index) => `<p>${index + 1}：${deepContinuation}</p>`),
        '</section>',
      ].join(''),
    };

    function assertChapter(html: string, scanSource: string, original: string, commentary?: string, figureSource?: string) {
      const { children } = parseDocument(html);
      const scan = DomUtils.findOne(node => Object.hasOwn(node.attribs, 'data-classical-scan'), children);
      const article = DomUtils.findOne(node => Object.hasOwn(node.attribs, 'data-article-reader'), children);
      assert.ok(scan && article, 'the chapter has an image pane alongside the reading pane');
      const scanImage = DomUtils.getElementsByTagName('img', scan.children)[0];
      assert.ok(scanImage?.attribs.src.startsWith(`${scanSource}?`), 'the scan appears in the middle pane');
      const zoom = DomUtils.findOne(node => node.name === 'a' && node.attribs['aria-haspopup'] === 'dialog', scan.children);
      assert.ok(zoom?.attribs.href.startsWith(scanSource), 'the scan has an authorized full-image preview');
      const originalParagraph = DomUtils.findOne(node => Object.hasOwn(node.attribs, 'data-classical-original'), article.children);
      assert.ok(originalParagraph);
      assert.equal(DomUtils.textContent(originalParagraph).trim(), original);
      if (commentary) {
        const explanation = DomUtils.findOne(node => Object.hasOwn(node.attribs, 'data-classical-commentary'), article.children);
        assert.ok(explanation);
        assert.equal(DomUtils.textContent(explanation).trim(), commentary);
      }
      const inlineImages = DomUtils.getElementsByTagName('img', article.children);
      assert.equal(inlineImages.length, 0, 'the reading column contains no images');
      const anchors = DomUtils.findAll(node => Object.hasOwn(node.attribs, 'data-classical-scan-anchor'), article.children);
      assert.deepEqual(anchors.map(node => node.attribs['data-classical-scan-anchor']), figureSource ? ['0', '1'] : ['0']);
      if (figureSource) assert.ok(html.includes(figureSource), 'the second image belongs to the authorized viewer');
      return zoom.attribs.href;
    }

    const draft = await write(libraryPath, { ...details, action: 'draft' });
    const draftPath = `/book-preview/${draft.id}/open`;
    const draftPage = await page(draftPath, ownerCookie);
    const draftImage = assertChapter(draftPage, trialScan.url, originalText, explanationText, illustration.url);
    assert.equal((await get(draftImage, ownerCookie)).status, 200);
    assert.equal((await get(draftImage, ordinaryCookie)).status, 401);
    assert.equal((await get(draftPath, ordinaryCookie)).status, 404);
    assert.equal((await get(`/api/media/${trialScan.id}?view=content`, vipCookie)).status, 404, 'the draft scan is still private');

    await write(`${libraryPath}/${draft.id}`, { ...details, action: 'publish', expectedUpdated: draft.date_updated }, 'PATCH');
    const trialPage = await page(`${resource}/open`, ordinaryCookie);
    const trialImage = assertChapter(trialPage, `/api/media/${trialScan.id}`, originalText, explanationText, `/api/media/${illustration.id}`);
    assert.equal((await get(trialImage, ordinaryCookie)).status, 200);
    assert.ok(!trialPage.includes(privateText) && !trialPage.includes(privateScan.id));

    const lockedPath = `${resource}/locked`;
    const locked = await page(lockedPath, ordinaryCookie);
    assertVipContact(locked, '980001', lockedPath);
    assert.ok(!locked.includes(privateText) && !locked.includes(privateScan.id));
    const allowed = await page(lockedPath, vipCookie);
    const protectedImage = assertChapter(allowed, `/api/media/${privateScan.id}`, privateText);
    assert.equal((await get(protectedImage, vipCookie)).status, 200);
    assert.equal((await get(protectedImage, ordinaryCookie)).status, 404);

    const manyScanPath = `${resource}/many-scans`;
    const partApi = `/api/content?view=book-part&kind=resource-center&id=${slug}&chapter=many-scans`;
    const plainOpening = await (await get(partApi, vipCookie)).json() as { html: string; parts: number };
    assert.ok(plainOpening.parts >= 3);
    assert.doesNotMatch(plainOpening.html, /同一段原文|第一段解读/, 'the service fixture starts with a scan-only fragment');
    const expandedOpening = parseDocument(await page(manyScanPath, vipCookie));
    const openingScan = DomUtils.findOne(node => Object.hasOwn(node.attribs, 'data-classical-scan'), expandedOpening.children);
    const openingArticle = DomUtils.findOne(node => Object.hasOwn(node.attribs, 'data-article-reader'), expandedOpening.children);
    assert.ok(openingScan && openingArticle);
    assert.equal(DomUtils.getElementsByTagName('img', openingScan.children).length, 1, 'only the active scan is rendered');
    assert.equal(DomUtils.getElementsByTagName('img', openingArticle.children).length, 0);
    const openingParts = DomUtils.findAll(node => Object.hasOwn(node.attribs, 'data-book-part'), openingArticle.children);
    assert.deepEqual(openingParts.map(node => node.attribs['data-book-part']), ['0', '1']);
    assert.match(DomUtils.textContent(openingParts[1]), /同一段原文.*第一段解读/s);
    assert.doesNotMatch(DomUtils.textContent(openingArticle), /12：第三个分片留到读者继续阅读/);
    assert.ok(DomUtils.findOne(node => node.attribs['data-book-continue'] === 'later', openingArticle.children));
    assert.doesNotMatch(await page(`${manyScanPath}?part=1`, vipCookie), /同一段原文|第一段解读/, 'explicit part navigation is left intact');
    const anchored = await page(`${manyScanPath}?block=many-scans-original&offset=0`, vipCookie);
    assert.match(anchored, /data-book-part="1"/);
    assert.doesNotMatch(anchored, /data-book-part="0"/, 'returning to a saved text position must not append the first fragment');
    assert.doesNotMatch(await page(manyScanPath, ordinaryCookie), /同一段原文|第一段解读/);
  });

  const { readerId } = preview.fixtures;
  const granted = await fetch(`${preview.origin}/api/manage/readers/${readerId}/vip-grant`, {
    method: 'POST', headers: ownerHeaders, body: JSON.stringify({ confirmId: readerId }), signal: AbortSignal.timeout(15000),
  });
  assert.equal(granted.status, 200);
  const unlocked = await page(trialContinuation, ordinaryCookie);
  assert.match(unlocked, /LOCAL TRIAL PRIVATE TEXT/);
  assert.doesNotMatch(unlocked, /data-book-vip-access/, 'the same reader session reads the chapter after the author grants VIP');

  const removed = await fetch(`${preview.origin}/api/author/profile`, {
    method: 'PATCH', headers: ownerHeaders, body: JSON.stringify({ name: '無相', social_links: [] }), signal: AbortSignal.timeout(15000),
  });
  assert.equal(removed.status, 200);
  const contactUnavailable = await page(trialContinuation, expiredCookie);
  assert.match(contactUnavailable, /开通渠道暂不可用/);
  assert.doesNotMatch(contactUnavailable, /<a\b[^>]*\bdata-vip-contact(?=[\s=>])/);
  assert.doesNotMatch(contactUnavailable, privateTrialContent);
});
