import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountAuthorLibrary } from '../src/author-library.ts';

const first = { id: '1', title: '第一本书', status: 'published', category: 'AI', subcategory: '智能体', updatedAt: '2026-12-01', hasDraft: true };
const second = { id: '2', title: '第二本书', status: 'draft', category: '古籍', subcategory: '经部', updatedAt: '2026-12-01', hasDraft: false };
const categories = [
  { name: 'AI', children: ['智能体'] },
  { name: '古籍', children: ['经部'] },
];
const guide = { id: '3', title: 'GitHub 小白入门指南', status: 'published' };

function setUp(t, overrides = {}) {
  const dom = new JSDOM('<main></main>');
  const root = dom.window.document.querySelector('main');
  const calls = [];
  const changes = [];
  const mount = mountAuthorLibrary(root, { books: [first, second], categories, guide }, {
    edit: (...args) => calls.push(['edit', ...args]),
    reload: () => calls.push(['reload']),
    onDirty: (dirty) => changes.push(dirty),
    onMove: () => {},
    saveOrder: async (ids, expectedIds) => {
      calls.push(['order', ids, expectedIds]);
      return ids;
    },
    saveClassification: async (book, classification) => {
      calls.push(['classify', book, classification]);
      return { ...book, ...classification, updatedAt: 'updated' };
    },
    addTag: async (tag) => {
      calls.push(['tag', tag]);
      return [...categories, { name: tag.name, children: [] }];
    },
    onError: (error) => calls.push(['error', error.message]),
    ...overrides,
  });
  t.after(() => { mount.dispose(); dom.window.close(); });
  return {
    root, calls, changes, mount,
    select(name, value) {
      const input = root.querySelector(`[name="${name}"]`);
      input.value = value;
      input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    },
    click(selector) { root.querySelector(selector).click(); },
  };
}

test('book names are selectable and usable without dragging; order save sends the original baseline', async (t) => {
  const { root, calls, changes, click } = setUp(t);
  const names = () => [...root.querySelectorAll('[data-library-book] strong')].map((title) => title.textContent);
  assert.deepEqual(names(), ['第一本书', '第二本书']);
  assert.equal(root.querySelector('[data-library-book="1"]').getAttribute('aria-pressed'), 'true');
  click('[data-library-book="2"]');
  click('[data-library-move="-1"]');
  assert.deepEqual(names(), ['第二本书', '第一本书']);
  assert.equal(root.querySelector('[data-library-book="2"]').getAttribute('aria-pressed'), 'true');
  assert.equal(changes.at(-1), true);
  click('[data-library-save-order]');
  await new Promise(setImmediate);
  assert.deepEqual(calls, [['order', ['2', '1'], ['1', '2']]]);
  assert.equal(changes.at(-1), false);
});

test('switching a main tag clears the old subtag and saves against the selected version', async (t) => {
  const { root, calls, changes, select, click } = setUp(t);
  select('library-category', '古籍');
  assert.equal(root.querySelector('[name="library-subcategory"]').value, '');
  assert.equal(root.querySelector('[data-library-book="2"]').disabled, true);
  select('library-subcategory', '经部');
  click('[data-library-save-classification]');
  await new Promise(setImmediate);
  assert.deepEqual(calls, [['classify', first, { category: '古籍', subcategory: '经部' }]]);
  assert.equal(changes.at(-1), false);
  assert.equal(root.querySelector('[data-library-book="2"]').disabled, false);
  click('[data-library-edit-guide]');
  assert.deepEqual(calls.at(-1), ['edit', 'resources', '3']);
});

test('new tags become selectable and unsaved text is guarded', async (t) => {
  const { root, calls, changes, click } = setUp(t);
  const toggle = root.querySelector('[data-library-toggle-tags]');
  const form = root.querySelector('[data-library-add-tag]');
  assert.equal(root.querySelector('[data-library-new]').nextElementSibling, toggle);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(toggle.getAttribute('aria-controls'), form.id);
  assert.equal(form.hidden, true);
  click('[data-library-toggle-tags]');
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(form.hidden, false);
  const name = root.querySelector('[name="library-tag-name"]');
  name.value = '哲学';
  name.dispatchEvent(new root.ownerDocument.defaultView.Event('input', { bubbles: true }));
  assert.equal(changes.at(-1), true);
  root.querySelector('[data-library-add-tag]').requestSubmit();
  await new Promise(setImmediate);
  assert.deepEqual(calls.at(-1), ['tag', { operation: 'add-category', name: '哲学' }]);
  assert.ok([...root.querySelector('[name="library-category"]').options].some((option) => option.value === '哲学'));
  assert.equal(changes.at(-1), false);
  assert.equal(form.hidden, true);
  assert.equal(root.ownerDocument.activeElement, toggle);
});

test('subtags stay with their parent and adding one preserves staged book changes', async (t) => {
  const { root, calls, changes, select, click } = setUp(t, {
    addTag: async (tag) => {
      calls.push(['tag', tag]);
      return [categories[0], { name: '古籍', children: ['经部', tag.name] }];
    },
  });
  click('[data-library-move="1"]');
  select('library-category', '古籍');
  click('[data-library-toggle-tags]');
  select('library-tag-type', 'sub');
  select('library-tag-parent', '古籍');
  const name = root.querySelector('[name="library-tag-name"]');
  name.value = '史部';
  name.dispatchEvent(new root.ownerDocument.defaultView.Event('input', { bubbles: true }));
  root.querySelector('[data-library-add-tag]').requestSubmit();
  await new Promise(setImmediate);
  assert.deepEqual(calls, [['tag', { operation: 'add-subcategory', category: '古籍', name: '史部' }]]);
  assert.equal(changes.at(-1), true);
  assert.equal(root.querySelector('[name="library-category"]').value, '古籍');
  assert.ok([...root.querySelector('[name="library-subcategory"]').options].some((option) => option.value === '史部'));
  select('library-category', 'AI');
  assert.ok(![...root.querySelector('[name="library-subcategory"]').options].some((option) => option.value === '史部'));
});

test('the bookshelf finds a title without changing selection or saved order', (t) => {
  const { root, changes, click } = setUp(t);
  const search = root.querySelector('[data-library-search]');
  const searchFor = (query) => {
    search.value = query;
    search.dispatchEvent(new root.ownerDocument.defaultView.Event('input', { bubbles: true }));
  };
  const visibleIds = () => [...root.querySelectorAll('[data-library-book]')].map(button => button.dataset.libraryBook);
  searchFor('第二');
  assert.deepEqual(visibleIds(), ['2']);
  click('[data-library-book="2"]');
  assert.match(root.querySelector('#author-library-selected-title').textContent, /第二本书/);
  searchFor('无此书');
  assert.deepEqual(visibleIds(), []);
  assert.equal(root.querySelector('[data-library-empty]').hidden, false);
  searchFor('');
  assert.deepEqual(visibleIds(), ['1', '2']);
  assert.equal(root.querySelector('[data-library-book="2"]').getAttribute('aria-pressed'), 'true');
  assert.equal(changes.at(-1), false);
});

test('a rejected classification remains dirty and keeps the prior server version', async (t) => {
  const { root, calls, changes, mount, select, click } = setUp(t, {
    saveClassification: async () => { throw new Error('内容已更新，请重新加载'); },
  });
  select('library-category', '古籍');
  click('[data-library-save-classification]');
  assert.equal(mount.isBusy(), true);
  await new Promise(setImmediate);
  assert.equal(mount.isBusy(), false);
  assert.equal(changes.at(-1), true);
  assert.deepEqual(calls, [['error', '内容已更新，请重新加载']]);
  click('[data-library-reset-classification]');
  assert.equal(root.querySelector('[name="library-category"]').value, 'AI');
  assert.equal(root.querySelector('[name="library-subcategory"]').value, '智能体');
  assert.equal(changes.at(-1), false);
});
