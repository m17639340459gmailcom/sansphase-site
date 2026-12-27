import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import postcss from 'postcss';
import { defaultCommunityBoards, installCommunityBoardCatalog, resetCommunityBoardCatalog, communityBoardHTML, communityBookmarksHTML, communityHomeHTML, communityTagHTML, type CommunityListing, type CommunityLoad, type CommunityTopic } from '../../src/community.ts';
import { startCommunityLayout } from '../../src/community-layout/runtime.ts';

const topic: CommunityTopic = {
  id: 't1', board: 'qa', title: '一条提问', excerpt: '开头。\n正文。',
  createdAt: '2026-11-22T15:00:00Z', lastActivityAt: '2026-11-22T15:00:00Z',
  author: { uid: '123', name: '作者', role: 'reader' }, likes: 36, replies: 2, views: 1198,
  thumbs: ['aaa', 'bbb'], tags: ['提示词'],
};
const list: CommunityLoad<CommunityListing> = { state: 'ready', data: { items: [topic], total: 1, page: 1, pageSize: 6 } };
const base = { t: (zh: string) => zh, esc: String, list, showTopicCovers: true, savedTopics: new Set(['t1']), sort: 'curated' as const };
const board = { ...base, members: false, summary: { state: 'loading' as const } };

for (const width of [1440, 390]) {
  test(`compact feed keeps space for covers and full-size controls at ${width}px`, async t => {
    const css = postcss.parse(await readFile(new URL('../../src/community-layout/feed.css', import.meta.url), 'utf8'));
    css.walkAtRules('media', rule => {
      const max = /^\(max-width:\s*(\d+)px\)$/.exec(rule.params);
      if (max && width <= Number(max[1])) rule.replaceWith(...rule.nodes!);
      else rule.remove();
    });
    const { window } = new JSDOM(`<style>${css}</style><main id="main" data-community-frame="stable">
      ${communityBoardHTML({ ...board, board: 'qa' })}
      <aside data-frame-right class="community-aside">
        <div class="community-ck-pill"><button class="community-button">签到</button></div>
        <section data-frame-hot><ol class="community-hot"><li>话题</li></ol><div class="community-creators"><ul></ul></div></section>
      </aside></main>`, { url: 'http://localhost/#/community/boards/qa' });
    const stop = startCommunityLayout(window.document, window);
    t.after(() => { stop(); window.close(); });
    const style = (selector: string) => window.getComputedStyle(window.document.querySelector(selector)!);
    const mobile = width === 390;
    assert.equal(style('.community-topic').minHeight, mobile ? '148px' : '156px');
    assert.equal(style('.community-topic').paddingTop, mobile ? '15px' : '17px');
    assert.equal(style('.community-feed-byline').marginBottom, '8px');
    const avatar = window.document.querySelector('.community-feed-byline > .community-av')!;
    for (const frame of ['is-staff-frame', 'is-vip-frame', 'is-frame-image', 'is-frame-orbit']) {
      avatar.classList.add(frame);
      const byline = style('.community-feed-byline');
      if (mobile) {
        assert.ok(parseFloat(byline.paddingInlineStart) >= 9, 'allow the 27px avatar frame to extend left');
        assert.equal(parseFloat(byline.paddingInlineStart), -parseFloat(byline.marginInlineStart));
        assert.equal(byline.overflowY, 'visible', 'the top and bottom of the frame remain visible');
      }
      assert.ok(parseFloat(window.getComputedStyle(avatar).marginInlineEnd) >= 5, 'keep the name clear of the frame');
      avatar.classList.remove(frame);
    }
    assert.equal(style('.community-topic-meta').marginTop, '10px');
    assert.doesNotMatch(style('.community-topic-meta').marginRight, /-/);
    assert.match(style('.community-topic-main').paddingInlineEnd, /var\(--topic-cover\)/);
    const [w, h = 1] = style('.community-topic-thumbs').aspectRatio.split('/').map(Number);
    assert.equal(w! / h, mobile ? 1.28 : 1.5);
    assert.equal(style('.community-sort-tabs button').minHeight, mobile ? '46px' : '54px');
    assert.equal(style('.community-filter-toggle').minHeight, '44px');
    assert.equal(style('[data-frame-right] .community-ck-pill').paddingTop, '17px');
    assert.equal(style('[data-frame-right] .community-ck-pill button').height, '36px');
    assert.equal(style('[data-frame-hot] .community-hot li').paddingTop, '9px');
    assert.equal(style('[data-frame-hot] .community-creators ul').gap, '14px');
  });
}

for (const [route, html] of [
  ['boards/qa', communityBoardHTML({ ...board, board: 'qa' })],
  ['tag/提示词', communityTagHTML({ ...base, tag: '提示词' })],
  ['bookmarks', communityBookmarksHTML(base)],
]) {
  test(`illustrated ${route} uses the same byline, preview, filters and metrics as the home stream`, () => {
    const { window } = new JSDOM(`<main id="main">${html}</main>`, { url: `http://localhost/#/community/${route}` });
    const stop = startCommunityLayout(window.document, window);
    try {
      const doc = window.document;
      assert.equal(doc.querySelector('.community-sort-tabs button')?.textContent, '推荐');
      assert.ok(doc.querySelector('.community-filter-toggle'));
      assert.ok(doc.querySelector('.community-feed-byline > .community-topic-board'));
      assert.equal(doc.querySelector('.community-topic-excerpt')?.textContent, '开头。');
      assert.equal(doc.querySelectorAll('.community-topic-thumbs img').length, 1);
      assert.equal(doc.querySelector('.community-feed-image-count')?.textContent, '2');
      assert.ok(doc.querySelector('.community-topic-meta .community-topic-replies')?.textContent?.includes('1,198'));
      assert.ok(doc.querySelector('.community-topic-meta button[aria-pressed="true"]:enabled'));
      if (route === 'boards/qa') {
        assert.equal(doc.querySelector('.community-board-hero .community-post')?.textContent, '在此发布');
        assert.equal(doc.querySelectorAll('.community-post').length, 1);
      }
    } finally { stop(); window.close(); }
  });
}

test('feed shows only confirmed image totals and leaves a single cover unmarked', () => {
  for (const [id, count, label] of [['qa', 1, undefined], ['qa', 4, '4'], ['showcase', 4, '4+']] as const) {
    const items = [{ ...topic, board: id, thumbs: Array.from({ length: count }, (_, i) => String(i)) }];
    const data = { items, total: 1, page: 1, pageSize: 6 };
    const doc = JSDOM.fragment(communityBoardHTML({ ...board, board: id, list: { state: 'ready', data } }));
    assert.equal(doc.querySelectorAll('.community-topic-thumbs img').length, 1);
    assert.equal(doc.querySelector('.community-feed-image-count')?.textContent, label);
  }
});

test('locked boards do not expose any topic rows or publishing action', () => {
  const html = communityBoardHTML({ ...board, board: 'vip' });
  assert.doesNotMatch(html, /一条提问|community-post|community-filter-toggle/);
});

test('active creators pair a known growth title with the board and never infer missing levels', () => {
  const hot: CommunityTopic[] = [
    { ...topic, author: { ...topic.author, growth: { level: 6, points: 120, configured: true } } },
    { ...topic, author: { ...topic.author, uid: '456', name: '另一位作者' } },
  ];
  const data = { total: 2, repliesToday: 0, checkinsToday: 0, boards: {}, tags: {}, hot };
  const doc = JSDOM.fragment(communityHomeHTML({ ...base, members: false, summary: { state: 'ready', data } }));
  const labels = [...doc.querySelectorAll('.community-creators small')];
  assert.deepEqual(labels.map(node => node.textContent), ['巡星 · 学习问答', '学习问答']);
  assert.equal(labels[0].querySelector('a')?.getAttribute('href'), '#/community/boards/qa');
});

test('a board with no active creators still scrolls its topics under a fixed heading', async t => {
  const css = await readFile(new URL('../../src/community-layout/feed.css', import.meta.url), 'utf8');
  const { window } = new JSDOM(`<style>${css}</style><main class="community-page" data-community-frame="stable">
    <aside data-frame-right class="community-aside"><section data-frame-hot><header>热门话题</header>
      <ol class="community-hot"><li>话题</li></ol>
    </section></aside></main>`);
  t.after(() => window.close());
  const slot = window.document.querySelector('[data-frame-hot]')!;
  assert.equal(window.getComputedStyle(slot).overflow, 'clip');
  assert.equal(window.getComputedStyle(slot.querySelector('.community-hot')!).overflowY, 'auto');
});

test('AI 速递 uses the selected feed heading, with its real board id and no duplicate toolbar', t => {
  const news = { ...defaultCommunityBoards[2], zh: 'AI资讯', id: 'site-news' };
  t.after(resetCommunityBoardCatalog);
  assert.ok(installCommunityBoardCatalog({ version: 99, items: [...defaultCommunityBoards, news] }));
  const doc = JSDOM.fragment(communityBoardHTML({ ...board, board: news.id }));
  assert.equal(doc.querySelector('[data-board]')?.getAttribute('data-board'), news.id);
  assert.equal(doc.querySelector('.community-feed-listhead h1')?.textContent, 'AI 速递');
  assert.equal(doc.querySelector('.community-feed-listlinks'), null);
  assert.ok(doc.querySelector('.community-filter-toggle'));
});
