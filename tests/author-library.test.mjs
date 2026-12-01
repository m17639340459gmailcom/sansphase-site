import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { createAuthorService } from '../server/author-service.ts';
import { publicPage } from '../server/content-delivery.ts';
import { createContentService } from '../server/content-service.ts';
import { visibleBootstrap } from '../server/reader-access.ts';

const origin = 'https://www.example.test';
const id = '00000000-0000-4000-8000-000000000001';
const secondId = '00000000-0000-4000-8000-000000000002';
const guideId = '00000000-0000-4000-8000-000000000003';
const editedAt = '2026-12-01T08:00:00.000Z';
const basePath = 'content/resource-center';

async function withLibrary(fn) {
  const rows = [
    {
      id, kind: 'resource-center', slug: 'first-book', title: '已经发布的书', status: 'published',
      updatedAt: editedAt, category: 'aI', tags: ['公用标签', { bookSubcategory: '入门' }],
      vip_only: true, trial_chapter_count: 1, body: '<h2>公开的篇章</h2><p>已经发布的正文</p>',
      pending_content: {
        title: '还没发布的标题', body: '<p>尚未发布的正文</p>', category: '预备归类',
        tags: ['草稿标签', { bookSubcategory: '待验证' }], trial_chapter_count: 2,
      },
    },
    { id: secondId, kind: 'resource-center', slug: 'second-book', title: '只有草稿', status: 'draft', updatedAt: editedAt, category: '内部选题', tags: [] },
    { id: guideId, kind: 'resources', slug: 'github-beginners-complete-guide', title: 'GitHub 小白入门指南', status: 'published', body: '<p>原始教程</p>', category: '实用教程' },
  ];
  let profile = { name: '作者', content_order: { 'resource-center': [id, secondId], software: [guideId] } };
  const read = rows.find.bind(rows);
  const store = {
    identity: async token => ({ id: token === 'owner-session' ? 'owner' : 'another-user' }),
    profile: async () => structuredClone(profile),
    list: async (_collection, { kind }) => structuredClone(rows.filter(row => row.kind === kind)),
    get: async (_collection, recordId) => structuredClone(read(row => row.id === recordId)),
    async save(_collection, recordId, patch) {
      const row = read(row => row.id === recordId);
      Object.assign(row, structuredClone(patch), { updatedAt: '2026-12-01T08:01:00.000Z' });
      return structuredClone(row);
    },
    async saveProfile(patch) {
      await new Promise(resolve => setImmediate(resolve));
      profile = { ...profile, ...structuredClone(patch) };
      return structuredClone(profile);
    },
    publicData: async () => [[], structuredClone(profile), [], structuredClone(rows)],
  };
  const author = createAuthorService({ store, url: origin, siteOrigin: origin, authorId: 'owner' });
  const server = createServer((req, res) => author.handle(req, res)).listen(0, '127.0.0.1');
  await once(server, 'listening');
  async function request(path, { method = 'GET', body, cookie = 'owner-session', expected = 200 } = {}) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/author/${path}`, {
      method,
      headers: {
        ...(cookie && { cookie: `sansphase_author_session=${cookie}` }),
        ...(method !== 'GET' && { origin, 'x-author-request': '1', 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    return result;
  }
  try {
    await fn(request, store, rows);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test('owner sees the bookshelf and separately finds the unchanged GitHub guide', async () => {
  await withLibrary(async request => {
    await request(`${basePath}?view=library`, { cookie: '', expected: 401 });
    await request(`${basePath}?view=library`, { cookie: 'other-session', expected: 403 });
    const data = await request(`${basePath}?view=library`);
    assert.deepEqual(data.books.map(book => book.id), [id, secondId]);
    assert.deepEqual(data.books[0], {
      id, title: '已经发布的书', status: 'published', category: 'AI', subcategory: '入门',
      updatedAt: editedAt, hasDraft: true,
    });
    assert.deepEqual(data.guide, { id: guideId, title: 'GitHub 小白入门指南', status: 'published' });
    assert.deepEqual(data.categories, [
      { name: '古籍', children: [] }, { name: 'AI', children: ['入门'] },
      { name: '预备归类', children: ['待验证'] }, { name: '内部选题', children: [] },
    ]);
    assert.deepEqual((await request(`content/resources/${guideId}`)).body, '<p>原始教程</p>');
    assert.equal((await request(basePath)).length, 2);
  });
});

test('custom empty labels and reorder coexist, with only public classification in reader lists', async () => {
  await withLibrary(async (request, store) => {
    const add = (body, expected = 200) => request(`${basePath}/library`, { method: 'POST', body, expected });
    const ordering = request(`${basePath}/reorder`, { method: 'POST', body: { ids: [secondId, id], expectedIds: [id, secondId] } });
    await Promise.all([add({ operation: 'add-category', name: '  哲学  ' }), ordering]);
    await add({ operation: 'add-category', name: 'ａｉ' }, 409);
    await add({ operation: 'add-category', name: ' ' }, 400);
    await add({ operation: 'add-subcategory', category: '不存在', name: '现代' }, 400);
    await add({ operation: 'add-subcategory', category: '哲学', name: '  西方   哲学 ' });
    await add({ operation: 'add-subcategory', category: '哲学', name: '西方 哲学' }, 409);
    await add({ operation: 'add-subcategory', category: 'ai', name: '应用' });
    const profile = await store.profile();
    assert.deepEqual(profile.content_order.software, [guideId]);
    const library = await request(`${basePath}?view=library`);
    assert.deepEqual(library.books.map(book => book.id), [secondId, id]);
    const content = createContentService({ url: origin, store });
    const { data } = await content.snapshot();
    const page = publicPage(visibleBootstrap(data, { role: 'reader' }), new URLSearchParams('view=list&kind=resource-center&category=AI'));
    assert.deepEqual(page.bookCategories, [
      { name: '古籍', children: [] }, { name: 'AI', children: ['应用', '入门'] },
      { name: '哲学', children: ['西方 哲学'] },
    ]);
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0].locked, true);
    assert.equal(page.items[0].bodyHTML, undefined);
    const anonymous = visibleBootstrap(data, false);
    assert.equal('bookCategories' in anonymous, false);
    assert.equal('bookCategories' in publicPage(data, new URLSearchParams('view=list&kind=resources')), false);
  });
});

test('quick classification preserves the published book, pending draft, and unrelated labels', async () => {
  await withLibrary(async (request, _store, rows) => {
    const classify = (body, expected = 200, bookId = id) => request(`${basePath}/${bookId}?view=classification`, { method: 'PATCH', body, expected });
    await request(`${basePath}/library`, { method: 'POST', body: { operation: 'add-subcategory', category: '古籍', name: '史部' } });
    await classify({ category: '古籍', subcategory: '待验证', expectedUpdated: editedAt }, 400);
    await classify({ category: '古籍', subcategory: '史部' }, 409);
    await classify({ category: '古籍', subcategory: '史部', expectedUpdated: editedAt }, 404, guideId);
    const before = structuredClone(rows[0]);
    const saved = await classify({ category: '古籍', subcategory: '史部', expectedUpdated: editedAt, body: '<p>应忽略</p>', status: 'draft' });
    assert.deepEqual(saved, {
      id, title: before.title, status: 'published', category: '古籍', subcategory: '史部',
      updatedAt: '2026-12-01T08:01:00.000Z', hasDraft: true,
    });
    assert.deepEqual(rows[0], {
      ...before, updatedAt: saved.updatedAt, category: '古籍', tags: ['公用标签', { bookSubcategory: '史部' }],
      pending_content: { ...before.pending_content, category: '古籍', tags: ['草稿标签', { bookSubcategory: '史部' }] },
    });
    await classify({ category: 'AI', subcategory: '', expectedUpdated: editedAt }, 409);
    await classify({ category: 'AI', subcategory: '', expectedUpdated: saved.updatedAt });
    assert.deepEqual(rows[0].tags, ['公用标签']);
    assert.deepEqual(rows[0].pending_content.tags, ['草稿标签']);
  });
});
