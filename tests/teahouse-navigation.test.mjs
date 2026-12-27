import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readFile } from 'node:fs/promises';
import { communityHomeHTML, communityBoardsHTML, boardHref, communityRoute } from '../src/community.mjs';
import { readCategories } from '../src/community-layout/board-links.ts';
import { evaluateInWebGLBrowser } from './helpers/webgl-browser.mjs';

const common = { t: zh => zh, esc: value => String(value ?? ''), members: true };
const summary = { state: 'ready', data: { total: 0, repliesToday: 0, checkinsToday: 0, boards: {}, tags: {}, hot: [] } };
const list = { state: 'ready', data: { items: [], total: 0, page: 1, pageSize: 20 } };

const preview = process.env.TEAHOUSE_COMMUNITY_URL;
test('the old tea-room bookmark keeps the five board shortcuts in its sidebar', async () => {
  const room = new JSDOM(await readFile(new URL('../src/teahouse/index.html', import.meta.url), 'utf8'));
  const rail = room.window.document.querySelector('.site-rail');
  assert.equal(rail.querySelector('.rail-heading')?.textContent, '社区板块');
  assert.deepEqual(
    Array.from(rail.querySelectorAll('.board-nav a[href^="/#/community/boards/"]'), link => link.getAttribute('href')),
    ['qa', 'showcase', 'tools', 'moments', 'meta'].map(id => '/#/community/boards/' + id),
  );
  assert.ok(rail.querySelector('[aria-current="page"][href="/teahouse"]'));
  assert.ok(rail.querySelector('a[href="/#/community/rules"]'));
  room.window.close();
});
test('the community preview uses the same member, enforces VIP access and preserves the standalone bookmark', { skip: !preview }, async () => {
  const { origin, hostname } = new URL(preview);
  assert.equal(hostname, '127.0.0.1');
  const config = await (await fetch(origin + '/api/content')).json();
  assert.equal(config.teahouseEnabled, true);
  const dom = new JSDOM(communityHomeHTML({ ...common, summary, list, sort: 'active', teahouseEnabled: config.teahouseEnabled }));
  const link = dom.window.document.querySelector('[data-board-id="vip"]');
  assert.equal(link.getAttribute('href'), '#/community/teahouse');
  assert.equal(link.target, '');
  const page = await fetch(origin + '/teahouse');
  assert.equal(page.status, 200);
  const room = new JSDOM(await page.text());
  for (const selector of ['#message-list', '#members-panel', '#composer #message-input', '#send-button']) {
    assert.ok(room.window.document.querySelector(selector), selector);
  }
  dom.window.close();
  room.window.close();
  const me = await (await fetch(origin + '/api/community/me')).json();
  const session = await fetch(origin + '/api/teahouse/session');
  assert.equal(session.status, 200);
  assert.ok(me.uid);
  assert.equal((await session.json()).actor.uid, me.uid);
  for (const path of ['session', 'messages']) {
    const denied = await fetch(origin + '/api/teahouse/' + path, { headers: { cookie: 'preview_as=assistant' } });
    assert.equal(denied.status, 403, 'an assistant without VIP cannot read the chat');
  }
});

test('enabled tea-room uses the community route; legacy VIP posts keep their original route', () => {
  assert.equal(communityRoute('#/community/teahouse').view, 'teahouse');
  assert.equal(communityRoute('#/community/teahouse/unsafe').view, 'unknown');
  for (const enabled of [false, true]) {
    const home = new JSDOM(communityHomeHTML({ ...common, summary, list, sort: 'active', teahouseEnabled: enabled }));
    const destination = enabled ? '#/community/teahouse' : '#/community/boards/vip';
    assert.equal(home.window.document.querySelector('[data-board-id="vip"]').getAttribute('href'), destination);
    assert.equal(readCategories(home.window.document.querySelector('.community-boards')).find(item => item.id === 'vip').href, destination);
    const directory = new JSDOM(communityBoardsHTML({ ...common, summary, teahouseEnabled: enabled }));
    assert.ok(directory.window.document.querySelector(`.community-board-card[href="${destination}"]`));
    assert.equal(home.window.document.querySelector('[data-board-id="qa"]').getAttribute('href'), '#/community/boards/qa');
    home.window.close(); directory.window.close();
  }
  assert.equal(boardHref('vip'), '#/community/boards/vip');
  assert.equal(communityRoute('#/community/boards/vip').view, 'board');
});

test('board sidebar does not accept an arbitrary path disguised as a chat entry', () => {
  const dom = new JSDOM(communityHomeHTML({ ...common, summary, list, sort: 'active', teahouseEnabled: true }));
  const source = dom.window.document.querySelector('.community-boards');
  source.querySelector('[data-board-id="vip"]').setAttribute('href', '#/community/teahouse/unsafe');
  assert.equal(readCategories(source).some(item => item.id === 'vip'), false);
  const unrelated = source.querySelector('[data-board-id="qa"]');
  unrelated.setAttribute('href', '#/community/teahouse');
  assert.equal(readCategories(source).some(item => item.id === 'qa'), false);
  dom.window.close();
});

test('entering and leaving the chat keeps the community document and navigation alive', { skip: !preview, timeout: 45000 }, async () => {
  const { origin, hostname } = new URL(preview);
  assert.equal(hostname, '127.0.0.1');
  const browser = process.env.TEAHOUSE_BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  const result = await evaluateInWebGLBrowser(browser, `(async () => {
    const wait = async check => {
      for (let i = 0; i < 150; i++) {
        if (check()) return;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      throw Error('Timed out: ' + check);
    };
    const entry = () => document.querySelector('#navigation [data-rail-shortcut="vip"]');
    await wait(() => entry());
    const frame = document.querySelector('[data-community-frame]'), nav = document.querySelector('#navigation');
    const room = () => frame.querySelector('[data-teahouse-room]')?.shadowRoot;
    const ready = () => room()?.querySelector('#message-input:enabled');
    const enter = () => {
      if (nav.closest('dialog:not([open])')) document.querySelector('button[data-action="menu"]').click();
      entry().click();
    };
    enter();
    await wait(ready);
    const first = room();
    const active = entry().getAttribute('aria-current');
    first.querySelector('#emoji-toggle').click();
    first.querySelector('[data-emoji]').click();
    const draft = ready().value;
    document.querySelector('[data-action="community-theme-toggle"]').click();
    await wait(() => getComputedStyle(first.host).colorScheme === 'dark');
    const preserved = draft.length > 0 && ready().value === draft;
    history.back();
    await wait(() => location.hash === '#/community/home' && !room());
    history.forward();
    await wait(ready);
    return { active, preserved, newRoom: first !== room() && !first.host.isConnected,
      stable: frame.isConnected && nav === document.querySelector('#navigation'),
      path: location.pathname + location.hash, single: !room().querySelector('.site-header, .site-rail, iframe') };
  })()`, origin + '/#/community/home');
  assert.deepEqual(result, { active: 'page', preserved: true, newRoom: true, stable: true, path: '/#/community/teahouse', single: true });
});
