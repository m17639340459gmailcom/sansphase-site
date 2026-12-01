import assert from 'node:assert/strict';
import test from 'node:test';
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
    assert.match(ordinary, /LOCAL PUBLIC CHAPTER THREE.*LOCAL CHAPTER CONTINUATION 13/s);
    assert.doesNotMatch(ordinary, /章节内翻页|href="[^"\n]*\?part=/);
    const legacy = await page(`${ordinaryChapter}?part=2`, cookie);
    assert.match(legacy, /LOCAL PUBLIC CHAPTER THREE.*LOCAL CHAPTER CONTINUATION 13/s);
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
  for (const cookie of [await login('vip@example.test'), ownerCookie]) {
    const chapter = await page(vipChapter, cookie);
    assert.match(chapter, /LOCAL VIP CHAPTER TWO/);
    assert.doesNotMatch(chapter, /data-book-vip-access/);
    const heading = chapter.match(/<header data-article-heading[^>]*>(.*?)<\/header>/s)?.[1] ?? '';
    assert.match(heading, /data-article-cover/);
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
  await t.test('author shelf changes reach the reader shelf without moving the guide into book data', async () => {
    const libraryPath = '/api/author/content/resource-center';
    const guidePath = `/resources/articles/${preview.fixtures.slugs.resource}`;
    async function write(path: string, body: object, method = 'POST') {
      const response = await fetch(preview.origin + path, {
        method, headers: ownerHeaders, body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
      });
      const data = await response.json();
      assert.equal(response.status, 200, JSON.stringify(data));
      return data;
    }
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
