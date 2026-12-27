import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import postcss from 'postcss';
import { communityInboxHTML, communityMemberHTML, communityStardustHTML } from '../../src/community-pages.ts';
import { composeCommunityStyles } from '../../scripts/compose-community-styles.mjs';
import type { Common } from '../../src/community.ts';

const common: Common = { t: zh => zh, esc: String };
const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new (html: string) => { window: Window & { close(): void } };
};
const cssPath = new URL('../../src/community-layout/member-pages.css', import.meta.url);
async function inspect(html: string, width: number, check: (doc: Document, style: (selector: string) => CSSStyleDeclaration) => void) {
  const css = postcss.parse(await composeCommunityStyles());
  css.walkAtRules('media', media => {
    const max = /max-width:\s*(\d+)px/.exec(media.params);
    if (!max || width > Number(max[1])) media.remove();
    else media.replaceWith(...media.nodes!);
  });
  const { window } = new JSDOM(`<style>${css}</style><body class="community-open community-frame-open"><div class="page community-page" data-community-frame="stable" data-frame-layout="single"><div class="community-frame-route">${html}</div></div></body>`);
  try {
    check(window.document, selector => window.getComputedStyle(window.document.querySelector(selector)!));
  } finally { window.close(); }
}

for (const width of [390, 1440]) test(`the member route keeps the cover, identity and compact actions at ${width}px`, async () => {
  const html = communityMemberHTML({ ...common, member: { state: 'ready', data: {
    person: { uid: '10001', name: '读者', role: 'reader', vip: false, level: 1 }, bio: '签名', joinedAt: null, cover: null, streak: 0,
    stats: { topics: 0, replies: 0, likes: 0, accepted: 0, featured: 0 }, follows: { followers: 0, following: 0 },
    following: false, self: true, badges: [], muted: null, canMute: false, canAppoint: false, steward: false,
    tab: 'badges', topics: [], replies: [], bookmarks: [], counts: { topics: 0, replies: 0, bookmarks: 0 },
    quick: { balance: 20, checkedIn: false, unread: 0, orders: 0 },
  } }, me: null });
  await inspect(html, width, (doc, style) => {
    assert.ok(doc.querySelector('[data-action="community-profile-edit"]'));
    assert.equal(style('.community-m-cover').position, 'relative');
    assert.match(style('.community-m-cover').backgroundImage, /ink-landscape\.webp/);
    assert.equal(style('.community-m-id > .community-av').width, width < 700 ? '62px' : '88px');
    if (width < 700) {
      assert.equal(style('.community-m-id > .community-av').alignSelf, 'start');
      assert.equal(style('.community-m-acts .community-button').paddingInline, '8px');
    }
    assert.equal(style('.community-me-quick').display, 'flex');
    assert.equal(style('.community-m-name p').marginTop, '12px');
    assert.equal(style('.community-tabs').gap, width < 700 ? '18px' : '24px');
    assert.equal(style('.community-tabs').marginTop, '16px');
    assert.equal(style('.community-tabs a').paddingTop, '14px');
    assert.equal(style('.community-badge-wall').gridTemplateColumns, `repeat(${width < 700 ? 2 : 3}, minmax(0, 1fr))`);
  });
});

for (const width of [320, 1440]) test(`member topics keep the avatar alongside the text and keep metadata clear of thumbnails at ${width}px`, async () => {
  await inspect(`<section class="community-member"><article class="community-topic">
    <a class="community-av"></a><div class="community-topic-main"><h3>主题</h3>
    <a class="community-topic-thumbs"></a><p class="community-topic-meta">最近回复</p></div>
    <a class="community-topic-replies"></a></article></section>`, width, (_, style) => {
    assert.equal(style('.community-topic').gridTemplateColumns, 'auto minmax(0, 1fr)');
    assert.equal(style('.community-topic').paddingTop, '16px');
    assert.equal(style('.community-topic-main').position, 'relative');
    assert.equal(style('.community-topic-meta').marginRight, '0px');
    assert.equal(style('.community-topic-replies').gridColumn, '2');
  });
});

test('the background picker keeps its label visible beside a long hint', async () => {
  await inspect('<div class="community-profile-section-foot"><label class="community-profile-picker community-button is-small">选择背景</label><p class="community-profile-hint">JPG、PNG、WebP</p></div>', 320, (_, style) => {
    assert.equal(style('.community-profile-picker').flexShrink, '0');
  });
});

for (const width of [320, 1440]) test(`compact inbox rows keep their unread state, action and secondary text at ${width}px`, async () => {
  const html = communityInboxHTML({ ...common, tab: 'all', inbox: { state: 'ready', data: {
    tab: 'all', unread: { all: 1, system: 1, thanks: 0, reply: 0 }, items: [{
      id: 'notice', type: 'system', actor: null, topicId: null, replyId: null, text: '消息',
      data: {}, link: null, count: 1, createdAt: '2026-01-01', read: false, topicTitle: '主题',
    }],
  } } });
  await inspect(html, width, (doc, style) => {
    assert.ok(doc.querySelector('[data-action="community-notice"].is-unread .community-udot'));
    assert.equal(style('.community-page-head').paddingTop, '16px');
    assert.equal(style('.community-note').paddingTop, '16px');
    assert.equal(style('.community-note').width, '100%');
    assert.equal(style('.community-note-t').fontSize, '16px');
    assert.equal(style('.community-note-ref').fontSize, '13px');
  });
});

for (const width of [320, 1440]) test(`compact wallet keeps its artwork, filters and debit rows at ${width}px`, async () => {
  const html = communityStardustHTML({ ...common, tab: 'ledger', stardust: { state: 'ready', data: {
    balance: 31, gainedToday: 0, behaviourToday: 0, dailyCap: 6, checkedIn: true, month: { gained: 0, spent: 10 },
    flow: 'out', ledger: [{ id: 'debit', amount: -10, kind: 'out', reason: 'redeem', createdAt: '2026-01-01', reverted: false, topic: null }],
    level: 2, owner: false, steward: false, stats: {}, progress: null,
  } } });
  await inspect(html, width, (doc, style) => {
    assert.ok(doc.querySelector('[data-flow="out"][aria-pressed="true"]'));
    assert.equal(style('.community-banner').minHeight, width < 700 ? '146px' : '168px');
    assert.equal(style('.community-tab-go').top, width < 700 ? '36px' : '58px');
    assert.equal(style('.community-banner dd').fontSize, width < 700 ? '32px' : '48px');
    assert.equal(style('.community-banner .community-stats').gridTemplateColumns, 'minmax(0, 1fr)');
    assert.equal(style('.community-ledger tbody tr').display, 'grid');
    assert.equal(style('.community-ledger tbody tr').paddingTop, '16px');
  });
  assert.match(await readFile(cssPath, 'utf8'), /\/assets\/community\/ink-night\.webp/);
  assert.deepEqual(await readFile(new URL('../../public/assets/community/ink-night.webp', import.meta.url)),
    await readFile(new URL('../../scripts/fixtures/ink-night.webp', import.meta.url)));
});
