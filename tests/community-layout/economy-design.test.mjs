import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { composeCommunityStyles } from '../../scripts/compose-community-styles.mjs';
import { communityCheckinHTML, communityRankHTML, communityShopHTML } from '../../src/community-pages.ts';

const common = { t: zh => zh, esc: String, now: Date.parse('2026-10-08T04:00:00Z') };
const ready = data => ({ state: 'ready', data });
const calendar = {
  checkedIn: false, streak: 1, balance: 20, month: '2026-10', days: ['2026-10-07'],
  earlyBirds: [], badges: [], makeup: { left: 2, days: ['2026-10-06'] },
};

test('check-in leads with Monday-based calendar and adjacent account summary, keeping read-only mode', () => {
  for (const owner of [false, true]) {
    const { window } = new JSDOM(communityCheckinHTML({ ...common, checkin: ready({ ...calendar, owner }) }));
    try {
      const doc = window.document;
      assert.equal(doc.querySelector('h1').textContent, '每日签到');
      assert.equal(doc.querySelector('.community-cal-week').textContent, '一二三四五六日');
      assert.equal(doc.querySelectorAll('.community-cal-empty').length, 3);
      assert.ok(doc.querySelector('.community-ck-calendar + .community-ck-summary'));
      assert.equal(doc.querySelectorAll('[data-action="community-makeup"]').length, owner ? 0 : 1);
      assert.equal(doc.querySelectorAll('.community-store-balance').length, owner ? 0 : 1);
      assert.ok(doc.querySelector('details:not([open]) .community-ck-cycle'));
    } finally { window.close(); }
  }
});

test('ranking shows the monthly leader and three visible boards together, with profile links and a highlighted reader', async () => {
  const person = { uid: '11001', name: '读者', role: 'reader', level: 1 };
  const rank = ready({ contributions: [{ person, score: 26 }], streaks: [{ person, streak: 8 }], early: [] });
  const page = communityRankHTML({ ...common, rank, me: person });
  const { window } = new JSDOM(`<style>${await composeCommunityStyles()}</style><main data-community-frame="stable" data-frame-view="rank">${page}</main>`);
  try {
    const doc = window.document;
    assert.equal(doc.querySelector('h1').textContent, '社区排行');
    const leader = doc.querySelector('.community-banner-lead');
    assert.ok(leader && !leader.closest('.sr-only, [hidden]'));
    assert.match(leader.textContent, /本月第一\s*读者/);
    assert.ok(leader.querySelector('.community-av'));
    assert.equal(doc.querySelector('[name="community-rank"]'), null);
    const grid = doc.querySelector('.community-rank-grid');
    assert.equal(window.getComputedStyle(grid).display, 'grid');
    assert.equal(window.getComputedStyle(doc.querySelector('.community-ranking-page')).gap, '18px');
    assert.deepEqual(Array.from(grid.querySelectorAll('h2'), el => el.textContent), ['本月贡献', '连签榜', '今日早鸟']);
    for (const panel of grid.children) {
      assert.notEqual(window.getComputedStyle(panel).display, 'none');
      assert.ok(!panel.querySelector('h2').closest('.sr-only, [hidden]'));
    }
    assert.match(grid.querySelector('.community-uname').href, /#\/community\/u\/11001/);
    assert.equal(doc.querySelector('.community-rank-month .is-me .community-rank-count').textContent, '26');
    assert.match(doc.querySelector('.community-rank-streak').textContent, /8 天/);
    assert.match(doc.querySelector('.community-rank-early').textContent, /还没有人/);
  } finally { window.close(); }
});

test('an empty monthly board has no invented leader and other boards remain independent', () => {
  const person = { uid: '11001', name: '读者', role: 'reader', level: 1 };
  const rank = ready({ contributions: [], streaks: [], early: [{ person, at: '2026-10-07T16:11:00Z' }] });
  const { window } = new JSDOM(communityRankHTML({ ...common, rank }));
  try {
    const doc = window.document;
    assert.equal(doc.querySelector('.community-banner-lead'), null);
    assert.equal(doc.querySelectorAll('.community-rank-grid section').length, 3);
    assert.equal(doc.querySelector('.community-rank-early .community-rank-count').textContent, '00:11');
    assert.equal(doc.querySelector('.community-rank-grid .is-me'), null);
  } finally { window.close(); }
});

test('one shop heading leads to categories, wallet and inventory without showing scroll tracks', async () => {
  const { window } = new JSDOM(communityShopHTML({ ...common, shop: ready({ balance: 16, items: [] }), tab: 'all' }));
  try {
    const doc = window.document;
    assert.equal(doc.querySelector('h1').textContent, '商店');
    assert.equal(doc.querySelector('.community-store-tabs'), null);
    assert.match(doc.querySelector('.community-store-balance').textContent, /16/);
    assert.match(doc.querySelector('.community-shop-cats').textContent, /我的兑换/);
    const css = await readFile(new URL('../../src/community-layout/store.css', import.meta.url), 'utf8');
    assert.doesNotMatch(css, /scrollbar-width:\s*(thin|auto)|scrollbar-color:/);
  } finally { window.close(); }
});
