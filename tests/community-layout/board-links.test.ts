import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test, type TestContext } from 'node:test';
import { communityBoardIconChoices } from '../../src/community-board-icons.ts';
import { communityBoards } from '../../src/community.ts';
import { readCategories } from '../../src/community-layout/board-links.ts';

const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new (html: string) => { window: Window };
};

function fixture(t: TestContext) {
  const markup = communityBoards.map(board => `<a class="community-board-link" href="#/community/boards/${board.id}"><span>${board.zh}</span><span class="community-board-count">3</span>${board.id === 'vip' ? '<span class="community-board-lock" aria-label="会员专属">VIP</span>' : ''}</a>`).join('');
  const { window } = new JSDOM(`<div class="community-boards">${markup}</div>`);
  t.after(() => window.close());
  return window.document.querySelector<HTMLElement>('.community-boards')!;
}

test('the full board list still supplies posting categories, labels and VIP hints', t => {
  const container = fixture(t);
  const catalog = readCategories(container);
  assert.deepEqual(catalog.map(item => item.label), communityBoards.map(board => board.zh));
  assert.equal(catalog.find(item => item.id === 'vip')?.lock, '会员专属');
  container.querySelector<HTMLElement>('.community-board-lock')!.hidden = true;
  container.prepend(container.lastElementChild!);
  const [first] = readCategories(container);
  assert.equal(first.id, 'vip');
  assert.equal(first.lock, null);
});

test('all author-created categories remain available without a sidebar slot limit', t => {
  const container = fixture(t);
  for (const choice of communityBoardIconChoices) container.insertAdjacentHTML('beforeend', `<a class="community-board-link" href="#/community/boards/icon-${choice.id}" data-board-id="icon-${choice.id}" data-board-icon="${choice.id}" data-board-color="${choice.color}" data-board-light-color="${choice.lightColor}"><span>${choice.zh}</span></a>`);
  const custom = readCategories(container).slice(communityBoards.length);
  assert.deepEqual(custom.map(({ icon, color, lightColor, label }) => [icon, color, lightColor, label]),
    communityBoardIconChoices.map(choice => [choice.id, choice.color, choice.lightColor, choice.zh]));
});

test('hidden, disabled, duplicate and unknown destinations are not used', t => {
  const container = fixture(t);
  container.querySelector<HTMLElement>('a[href$="/vip"]')!.hidden = true;
  container.querySelector('a[href$="/meta"]')!.setAttribute('aria-disabled', 'true');
  container.append(container.querySelector('a[href$="/qa"]')!.cloneNode(true));
  container.insertAdjacentHTML('beforeend', '<a class="community-board-link" href="#/community/boards/unknown"><span>未知板块</span></a>');
  assert.deepEqual(readCategories(container).map(item => item.id), communityBoards.filter(item => !['vip', 'meta'].includes(item.id)).map(item => item.id));
});

test('new board links reject unsafe ids, mismatched metadata, unsupported icons and unsafe colors', t => {
  const container = fixture(t);
  for (const [id, metadata] of [
    ['board-1', 'data-board-id="board-2" data-board-icon="box" data-board-color="#8fd0c8" data-board-light-color="#2c6d65"'],
    ['board-2', 'data-board-id="board-2" data-board-icon="unknown" data-board-color="#8fd0c8" data-board-light-color="#2c6d65"'],
    ['board-3', 'data-board-id="board-3" data-board-icon="box" data-board-color="red;display:none" data-board-light-color="#2c6d65"'],
    ['board-4', 'data-board-id="board-4" data-board-icon="box"'],
    ['board-5?mode=edit', 'data-board-id="board-5?mode=edit" data-board-icon="box" data-board-color="#8fd0c8" data-board-light-color="#2c6d65"'],
  ]) container.insertAdjacentHTML('beforeend', `<a class="community-board-link" href="#/community/boards/${id}" ${metadata}><span>无效板块</span></a>`);
  assert.equal(readCategories(container).length, communityBoards.length);
});
