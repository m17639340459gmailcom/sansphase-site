import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { communityComposeHTML, editingFrom } from '../src/community-post.ts';
import { communityBoards, composeHref } from '../src/community.ts';
import { composeCommunityStyles } from '../scripts/compose-community-styles.mjs';

const common = { t: zh => zh, esc: value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'), members: true, me: { name: '预览读者', role: 'reader', level: 2, agreed: true } };

test('simple write has one heading, accessible labels and only permitted compose destinations', async () => {
  const css = await composeCommunityStyles();
  const html = communityComposeHTML({ ...common, board: 'qa', simple: true, members: false });
  const { window } = new JSDOM(`<style>${css}</style>${html}`);
  try {
    const doc = window.document;
    assert.equal(doc.querySelector('h1').textContent, '发布主题');
    assert.equal(doc.querySelector('.community-crumb'), null);
    assert.equal(doc.querySelector('.community-compose-destination [aria-current]').textContent, '学习问答');
    assert.deepEqual([...doc.querySelectorAll('.community-compose-destination a')].map(a => a.getAttribute('href')),
      communityBoards.filter(b => !['qa', 'vip'].includes(b.id)).map(b => composeHref(b.id)));
    for (const id of ['community-title', 'community-body']) assert.ok(doc.querySelector(`label.sr-only[for="${id}"]`));
    assert.equal(window.getComputedStyle(doc.querySelector('[data-preview-for="community-body"]')).display, 'none');
    assert.equal(doc.querySelector('.community-compose-destination a[href$="/vip"]'), null);
    assert.ok(doc.querySelector('[data-compose-extras] input[name="tags"]'));
  } finally { window.close(); }
});

test('editing keeps its destination locked and separate tea rooms are not offered as posting boards', () => {
  const editing = { id: 'one', board: 'showcase', title: '作品', body: '正文', tags: [] };
  const edit = new JSDOM(communityComposeHTML({ ...common, board: 'qa', simple: true, editing }));
  const write = new JSDOM(communityComposeHTML({ ...common, board: 'qa', simple: true, teahouseEnabled: true }));
  try {
    const doc = edit.window.document;
    assert.equal(doc.querySelector('h1').textContent, '编辑主题');
    assert.equal(doc.querySelector('.community-crumb, .community-compose-destination a'), null);
    assert.equal(doc.querySelector('input[name="board"]').value, 'showcase');
    assert.equal(doc.querySelector('input[name="title"]').value, '作品');
    assert.equal(write.window.document.querySelector('.community-compose-destination a[href$="/vip"]'), null);
  } finally { edit.window.close(); write.window.close(); }
});

for (const board of ['qa', 'showcase', 'tools', 'moments', 'meta', 'vip']) {
  test(`simple compose ${board}: fixed board, required text and first-image cover, optional extras`, () => {
    const dom = new JSDOM(communityComposeHTML({ ...common, board, simple: true }));
    const doc = dom.window.document;
    assert.equal(doc.querySelectorAll('input[name="board"]').length, 1);
    assert.equal(doc.querySelector('input[name="board"]').type, 'hidden');
    assert.equal(doc.querySelector('input[name="board"]').value, board);
    assert.equal(doc.querySelector('.community-board-pick'), null);
    assert.equal(doc.querySelector('textarea[name="body"]').required, true);
    assert.equal(doc.querySelector('textarea[name="body"]').minLength, 1);
    assert.equal(doc.querySelector('[name="title"]').required, true);
    assert.equal(doc.querySelectorAll('[required]').length, 2);
    assert.ok(doc.querySelector('[data-community-upload]'));
    assert.match(doc.querySelector('.community-editor-caption').textContent, /至少 1 张图片，第一张自动作为封面/);
    assert.equal(doc.querySelector('[data-community-upload]').accept, 'image/jpeg,image/png,image/webp');
    assert.equal(doc.querySelector('[name="price"], [name="bounty"]'), null);
    if (board === 'showcase') {
      const price = doc.querySelector('[name="promptPrice"]');
      assert.equal(price.type, 'number');
      assert.equal(price.min, '5'); assert.equal(price.max, '50'); assert.equal(price.step, '1');
      assert.equal(price.disabled, true); assert.equal(price.required, false);
      assert.equal(doc.querySelector('[data-price-row]').hidden, true);
      assert.equal(doc.querySelectorAll('[name="promptMode"]').length, 3);
    } else assert.equal(doc.querySelector('[name="promptPrice"], [name="promptMode"]'), null);
    assert.equal(doc.querySelector('.community-compose-side'), null);
    assert.ok(doc.querySelector('details[data-compose-extras]'));
    dom.window.close();
  });
}

test('simple work edits retain the paid prompt and the author-defined integer amount', () => {
  const editing = { id: 'work', board: 'showcase', title: '作品', body: '正文', tags: [],
    meta: { tools: '', model: '', usage: '', prompt: 'the original prompt', promptMode: 'paid', price: 17 } };
  const dom = new JSDOM(communityComposeHTML({ ...common, board: 'showcase', simple: true, editing }));
  const doc = dom.window.document, price = doc.querySelector('[name="promptPrice"]');
  assert.equal(doc.querySelector('[name="prompt"]').value, editing.meta.prompt);
  assert.equal(doc.querySelector('[name="promptMode"]:checked').value, 'paid');
  assert.equal(price.value, '17'); assert.equal(price.disabled, false); assert.equal(price.required, true);
  assert.equal(doc.querySelector('[data-price-row]').hidden, false);
  assert.equal(doc.querySelector('[name="promptPrivate"]'), null);
  dom.window.close();
});

test('editing an untitled post keeps title empty instead of storing the generated excerpt', () => {
  const draft = editingFrom({ state: 'ready', data: { topic: { id: 'a', board: 'qa', title: '正文摘要', rawTitle: '', body: '正文摘要', tags: [] } } });
  assert.equal(draft.title, '');
});
