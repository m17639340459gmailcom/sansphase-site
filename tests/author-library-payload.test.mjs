import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { getPayload } from 'payload';
import { createAuthorService } from '../server/author-service.ts';
import { publicPage } from '../server/content-delivery.ts';
import { createContentService } from '../server/content-service.ts';
import { makePayloadConfig } from '../server/payload/config.ts';
import { createPublicationRevision } from '../server/payload/publication-revision.ts';
import { createPayloadStore } from '../server/payload/store.ts';

test('book classification and empty labels persist through Payload and refresh the reader snapshot', { timeout: 30_000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sansphase-library-test-'));
  const credentials = { email: 'owner@example.test', password: randomBytes(24).toString('hex') };
  const origin = 'https://www.example.test';
  const path = 'content/resource-center';
  let payload, revision, server;
  try {
    payload = await getPayload({ config: makePayloadConfig({ directory, secret: randomBytes(48).toString('hex'), push: true }) });
    const owner = await payload.create({ collection: 'authors', data: { ...credentials, role: 'owner' } });
    await payload.create({ collection: 'site_profile', data: { name: '作者' } });
    const store = createPayloadStore(payload, { directory, authorId: owner.id });
    const cookie = `sansphase_author_session=${await store.login(credentials)}`;
    const author = createAuthorService({ store, url: origin, siteOrigin: origin, authorId: owner.id });
    server = createServer((req, res) => author.handle(req, res)).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = `http://127.0.0.1:${server.address().port}/api/author/`;
    async function request(route, method = 'GET', input) {
      const response = await fetch(address + route, {
        method, headers: { cookie, origin, 'x-author-request': '1', 'content-type': 'application/json' },
        body: input === undefined ? undefined : JSON.stringify(input),
      });
      const result = await response.json();
      assert.equal(response.status, 200, JSON.stringify(result));
      return result;
    }
    const input = { title: '原题', body: '<p>已发布正文</p>', slug: 'library-book', category: 'AI', subcategory: '开发', tags: ['原标签'] };
    const published = await request(path, 'POST', { ...input, action: 'publish' });
    const draft = await request(`${path}/${published.id}`, 'PATCH', {
      ...input, title: '另外的草稿题', body: '<p>草稿正文</p>', tags: ['草稿标签'],
      action: 'draft', expectedUpdated: published.date_updated,
    });
    revision = createPublicationRevision(directory);
    const content = createContentService({ store, url: origin, revision: revision.read });
    const catalogue = async () => publicPage((await content.snapshot()).data, new URLSearchParams('view=list&kind=resource-center'));
    assert.equal((await catalogue()).items[0].category, 'AI');

    await request(`${path}/library`, 'POST', { operation: 'add-category', name: '哲学' });
    await request(`${path}/library`, 'POST', { operation: 'add-subcategory', category: '古籍', name: '子部' });
    const updated = await request(`${path}/${published.id}?view=classification`, 'PATCH', {
      category: '古籍', subcategory: '子部', expectedUpdated: draft.date_updated,
    });
    const reloaded = await request(`${path}?view=library`);
    assert.deepEqual(reloaded.books, [updated]);
    assert.ok(reloaded.categories.some(group => group.name === '哲学' && group.children.length === 0));
    const current = await payload.findByID({ collection: 'library_entries', id: published.id });
    assert.equal(current.title, '原题');
    assert.equal(current.body, '<p>已发布正文</p>');
    assert.equal(current.status, 'published');
    assert.deepEqual(current.tags, ['原标签', { bookSubcategory: '子部' }]);
    assert.equal(current.pending_content.title, '另外的草稿题');
    assert.equal(current.pending_content.body, '<p>草稿正文</p>');
    assert.deepEqual(current.pending_content.tags, ['草稿标签', { bookSubcategory: '子部' }]);
    const reader = await catalogue();
    assert.equal(reader.items[0].category, '古籍');
    assert.equal(reader.items[0].subcategory, '子部');
    assert.ok(reader.bookCategories.some(group => group.name === '哲学' && group.children.length === 0));
  } finally {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    revision?.close();
    if (payload) {
      await payload.destroy();
      payload.db.client.close();
    }
    // Windows libSQL can retain a handle until process exit.
    const target = resolve(directory);
    if (dirname(target) !== resolve(tmpdir()) || !basename(target).startsWith('sansphase-library-test-'))
      throw Error('Unexpected cleanup directory');
    await rm(target, { recursive: true, force: true, maxRetries: 2, retryDelay: 50 }).catch(error => {
      if (error.code !== 'EBUSY') throw error;
    });
  }
});
