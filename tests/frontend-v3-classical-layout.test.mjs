import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareClassicalBookLayout } from '../previews/frontend-v3/src/lib/classical-book-layout.ts';
import { loadLocalBookChapter } from '../previews/frontend-v3/src/lib/local-book-preview.ts';

const imageId = '5360f00a-4e2d-44a4-95dc-6d330d0d4689';
const imageFile = `/api/media/${imageId}`;
const privateImageFile = `/api/author/media/${imageId}`;
const sizedImage = '?w=1280&view=content';
const sizedImageHtml = '?w=1280&amp;view=content';

function block(id, element, offset = 0) {
  return `<div class="book-block" data-book-block="${id}" data-book-offset="${offset}">${element}</div>`;
}

test('classical roles win over prose heuristics and scans preserve chapter fragment order', () => {
  const input = [
    block('scan-one', `<img data-book-role="scan" src="${imageFile}${sizedImageHtml}" alt="第一面">`),
    block('original', '<p data-book-role="original">解读：原书标题</p>') +
      block('original', '<p data-book-role="original">续写原文</p>', 1000) +
      block('commentary', '<p data-book-role="commentary">原文：这是解读的一部分</p>') +
      block('ordinary', `<img src="${imageFile}${sizedImageHtml}" alt="普通配图">`),
    block('legacy', '<p>原书影像</p>'),
    block('scan-two', `<img src="${imageFile}${sizedImageHtml}" alt="第二面">`) +
      block('legacy-original', '<p>原文：历史内容</p>') +
      block('legacy-commentary', '<p>解读：历史内容的说明</p>'),
  ];
  const { fragments, scans } = prepareClassicalBookLayout(input);
  assert.deepEqual(scans.map(({ alt }) => alt), ['第一面', '第二面']);
  assert.match(fragments[0], /data-book-block="scan-one"[^>]+data-classical-scan-anchor="0"[^>]*><\/div>/);
  assert.match(fragments[1], /data-book-block="original" data-book-offset="0" data-classical-original/);
  assert.match(fragments[1], /data-book-block="original" data-book-offset="1000" data-classical-original/);
  assert.match(fragments[1], /data-book-block="commentary"[^>]+data-classical-commentary/);
  assert.match(fragments[1], /alt="普通配图"/);
  assert.match(fragments[2], /data-book-block="legacy"[^>]+ hidden/);
  assert.match(fragments[3], /data-book-block="scan-two"[^>]+data-classical-scan-anchor="1"[^>]*><\/div>/);
  assert.match(fragments[3], /data-book-block="legacy-original"[^>]+data-classical-original/);
  assert.match(fragments[3], /data-book-block="legacy-commentary"[^>]+data-classical-commentary/);
});

test('author and published scans retain their own original media endpoints', () => {
  const privateScan = block('draft-scan', `<img data-book-role="scan" src="${privateImageFile}${sizedImageHtml}" alt="作者书影">`);
  const draft = prepareClassicalBookLayout([privateScan], 'author');
  assert.deepEqual(draft.scans.map(({ preview, original }) => ({ preview, original })), [{
    preview: `${privateImageFile}${sizedImage}`,
    original: `${privateImageFile}?view=content`,
  }]);
  const published = prepareClassicalBookLayout([privateScan]);
  assert.deepEqual(published.scans, []);
  assert.equal(published.fragments[0], privateScan);

  const publicScan = block('public-scan', `<img data-book-role="scan" src="${imageFile}${sizedImageHtml}&amp;preview=existing.grant">`);
  assert.equal(prepareClassicalBookLayout([publicScan]).scans[0]?.original, `${imageFile}?view=content&preview=existing.grant`);
  assert.deepEqual(prepareClassicalBookLayout([publicScan], 'author').scans, []);
  const privateGrant = privateScan.replace('view=content', 'view=content&amp;preview=existing.grant');
  assert.deepEqual(prepareClassicalBookLayout([privateGrant], 'author').scans, []);
  const legacyDraft = prepareClassicalBookLayout([block('legacy', '<p>原书影像</p>') + privateScan.replace(' data-book-role="scan"', '')], 'author');
  assert.equal(legacyDraft.scans[0]?.original, `${privateImageFile}?view=content`);
});

test('author chapter loader preserves every ordered fragment for the reader', async () => {
  const chapter = { id: 'chapter-one', title: '第一章', parts: 2 };
  const draft = { id: 'book-one', previewId: imageId, book: { revision: 'revision-one' } };
  const requests = [];
  const fetcher = async (url, init) => {
    const part = Number(url.searchParams.get('part'));
    requests.push(part);
    assert.equal(init.headers.Cookie, 'sansphase_author_session=test-session');
    return Response.json({ revision: draft.book.revision, chapter: chapter.id, part, parts: chapter.parts, html: `part ${part}` });
  };
  const fragments = await loadLocalBookChapter(new URL('https://localhost'), 'test-session', draft, chapter, fetcher);
  assert.deepEqual(fragments, ['part 0', 'part 1']);
  assert.deepEqual(requests, [0, 1]);
});
